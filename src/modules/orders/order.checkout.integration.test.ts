import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import mongoose from "mongoose";

import { env } from "../../config/env.js";
import { Cart } from "../cart/cart.model.js";
import { Coupon } from "../coupons/coupon.model.js";
import { Address } from "../addresses/address.model.js";
import { createAddress, deleteAddress } from "../addresses/address.service.js";
import { Order } from "./order.model.js";
import { Product } from "../products/product.model.js";
import { Payment } from "../payments/payment.model.js";
import { Refund } from "../refunds/refund.model.js";
import { RefreshSession } from "../users/refreshSession.model.js";
import { AuditLog } from "../audit/auditLog.model.js";
import { PaymentIssue } from "../paymentIssues/paymentIssue.model.js";
import { InventoryLedger } from "../inventory/inventoryLedger.model.js";
import { JobLease } from "../../jobs/jobLease.model.js";
import { User } from "../users/user.model.js";
import { createOrder, updateOrderStatus } from "./order.service.js";
import { STANDARD_SHIPPING_FEE_PAISE } from "./shipping.js";
import { processRazorpayWebhook } from "../payments/payment.service.js";

const TEST_DATABASE_NAME = "nexto_backend_test";
const shippingAddress = {
  fullName: "Integration Tester",
  phone: "+14155550123",
  addressLine1: "123 Test Street",
  addressLine2: "",
  city: "Test City",
  state: "Test State",
  postalCode: "12345",
  country: "Test Country",
};

describe("transactional checkout integration", () => {
  it(
    "reserves stock and coupon usage, restores both on cancellation, and prevents overselling",
    { skip: process.env.RUN_DB_INTEGRATION !== "1" },
    async () => {
      assert.equal(
        new URL(env.MONGODB_URI).pathname.replace(/^\//, ""),
        TEST_DATABASE_NAME,
        "integration tests require the dedicated nexto_backend_test database",
      );

      await mongoose.connect(env.MONGODB_URI);

      try {
        await mongoose.connection.dropDatabase();
        await Promise.all([
          User.syncIndexes(),
          Product.syncIndexes(),
          Cart.syncIndexes(),
          Coupon.syncIndexes(),
          Order.syncIndexes(),
          Payment.syncIndexes(),
          Refund.syncIndexes(),
          RefreshSession.syncIndexes(),
          AuditLog.syncIndexes(),
          PaymentIssue.syncIndexes(),
          InventoryLedger.syncIndexes(),
          JobLease.syncIndexes(),
          Address.syncIndexes(),
        ]);

        const [couponUser, buyerOne, buyerTwo] = await User.create([
          {
            name: "Coupon Buyer",
            email: "coupon-buyer@example.test",
            passwordHash: "test-hash",
          },
          {
            name: "Buyer One",
            email: "buyer-one@example.test",
            passwordHash: "test-hash",
          },
          {
            name: "Buyer Two",
            email: "buyer-two@example.test",
            passwordHash: "test-hash",
          },
        ]);
        assert.ok(couponUser && buyerOne && buyerTwo);

        const firstAddress = await createAddress(couponUser.id, {
          ...shippingAddress,
          label: "Home",
          isDefault: true,
        });
        const secondAddress = await createAddress(couponUser.id, {
          ...shippingAddress,
          label: "Work",
          city: "Second City",
          isDefault: true,
        });
        assert.equal(
          await Address.countDocuments({
            userId: couponUser._id,
            isDefault: true,
          }).exec(),
          1,
        );
        await deleteAddress(couponUser.id, secondAddress.id);
        assert.equal(
          (await Address.findById(firstAddress._id).exec())?.isDefault,
          true,
        );

        const couponProduct = await Product.create({
          name: "Coupon Test Product",
          slug: "coupon-test-product",
          description: "Integration test product",
          price: 1000,
          category: "Test",
          variants: [{ sku: "COUPON-1", size: "M", color: "Blue", stock: 3 }],
        });
        const coupon = await Coupon.create({
          code: "TEST200",
          discountType: "fixed",
          discountValue: 200,
          startsAt: new Date(Date.now() - 60_000),
          expiresAt: new Date(Date.now() + 60 * 60_000),
          usageLimit: 5,
        });

        await Cart.create({
          userId: couponUser._id,
          items: [{ productId: couponProduct._id, sku: "COUPON-1", quantity: 1 }],
        });

        const checkoutInput = {
          shippingAddress,
          paymentMethod: "cod" as const,
          couponCode: coupon.code,
        };
        const checkoutKey = "integration-checkout-key-0001";
        const discountedOrder = await createOrder(couponUser.id, checkoutInput, checkoutKey);
        const retriedOrder = await createOrder(couponUser.id, checkoutInput, checkoutKey);
        assert.equal(String(retriedOrder._id), String(discountedOrder._id));
        assert.equal((await Product.findById(couponProduct._id).exec())?.variants[0]?.stock, 2, "retry must not reserve stock twice");

        await assert.rejects(
          createOrder(couponUser.id, { ...checkoutInput, paymentMethod: "razorpay" }, checkoutKey),
          (error: unknown) => typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "IDEMPOTENCY_KEY_REUSED",
        );

        assert.equal(discountedOrder.subtotal, 1000);
        assert.equal(discountedOrder.discount, 200);
        assert.equal(
          discountedOrder.shippingFee,
          STANDARD_SHIPPING_FEE_PAISE,
          "orders below the free-delivery threshold pay the flat shipping fee",
        );
        assert.equal(discountedOrder.total, 800 + STANDARD_SHIPPING_FEE_PAISE);
        assert.equal((await Coupon.findById(coupon._id).exec())?.usageCount, 1);
        assert.equal(
          (await Product.findById(couponProduct._id).exec())?.variants[0]?.stock,
          2,
        );

        await updateOrderStatus(discountedOrder.id, { status: "cancelled" });
        assert.equal((await Coupon.findById(coupon._id).exec())?.usageCount, 0);
        assert.equal(
          (await Product.findById(couponProduct._id).exec())?.variants[0]?.stock,
          3,
        );

        const raceProduct = await Product.create({
          name: "Concurrent Test Product",
          slug: "concurrent-test-product",
          description: "Integration test product",
          price: 1000,
          category: "Test",
          variants: [{ sku: "RACE-1", size: "M", color: "Black", stock: 1 }],
        });

        await Cart.create([
          {
            userId: buyerOne._id,
            items: [{ productId: raceProduct._id, sku: "RACE-1", quantity: 1 }],
          },
          {
            userId: buyerTwo._id,
            items: [{ productId: raceProduct._id, sku: "RACE-1", quantity: 1 }],
          },
        ]);

        const checkoutResults = await Promise.allSettled([
          createOrder(buyerOne.id, { shippingAddress, paymentMethod: "cod" }),
          createOrder(buyerTwo.id, { shippingAddress, paymentMethod: "cod" }),
        ]);

        assert.equal(
          checkoutResults.filter((result) => result.status === "fulfilled").length,
          1,
        );
        assert.equal(
          (await Product.findById(raceProduct._id).exec())?.variants[0]?.stock,
          0,
        );

        const paymentOrder = await Order.create({
          userId: buyerOne._id,
          items: [
            {
              productId: raceProduct._id,
              productName: raceProduct.name,
              slug: raceProduct.slug,
              sku: "RACE-1",
              size: "M",
              color: "Black",
              unitPrice: 1000,
              quantity: 1,
              lineTotal: 1000,
            },
          ],
          shippingAddress,
          subtotal: 1000,
          shippingFee: 0,
          total: 1000,
          paymentMethod: "razorpay",
          paymentStatus: "pending",
          paymentExpiresAt: new Date(Date.now() + 60 * 60_000),
        });
        const providerOrderId = "provider-order-integration";
        await Payment.create({
          orderId: paymentOrder._id,
          userId: buyerOne._id,
          provider: "razorpay",
          providerOrderId,
          amount: 1000,
          currency: "INR",
          status: "created",
        });

        const sendWebhook = async (event: string, eventId: string) => {
          const rawBody = Buffer.from(
            JSON.stringify({
              event,
              payload: {
                payment: {
                  entity: {
                    id: "provider-payment-integration",
                    order_id: providerOrderId,
                    amount: 1000,
                    currency: "INR",
                  },
                },
              },
            }),
          );
          const signature = createHmac(
            "sha256",
            env.RAZORPAY_WEBHOOK_SECRET,
          )
            .update(rawBody)
            .digest("hex");

          return processRazorpayWebhook(rawBody, signature, eventId);
        };

        await sendWebhook("payment.captured", "capture-event-integration");
        const duplicateResult = await sendWebhook(
          "payment.captured",
          "capture-event-integration",
        );
        assert.equal(duplicateResult.duplicate, true);

        await sendWebhook("payment.failed", "late-failure-integration");
        assert.equal(
          (await Payment.findOne({ providerOrderId }).exec())?.status,
          "captured",
        );
        assert.equal(
          (await Order.findById(paymentOrder._id).exec())?.paymentStatus,
          "paid",
        );

        // A captured event without a local payment record must create a durable reconciliation issue.
        const orphanRawBody = Buffer.from(JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "provider-payment-orphan", order_id: "provider-order-orphan", amount: 2500, currency: "INR" } } } }));
        const orphanSignature = createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET).update(orphanRawBody).digest("hex");
        const orphanResult = await processRazorpayWebhook(orphanRawBody, orphanSignature, "orphan-capture-event");
        assert.equal(orphanResult.reconciliationRequired, true);
        assert.equal(await PaymentIssue.countDocuments({ providerEventId: "orphan-capture-event", status: "open" }).exec(), 1);

        // COD is only recognized as paid when the authorized order workflow records delivery.
        const codOrder = await Order.create({ userId: buyerOne._id, items: [{ productId: raceProduct._id, productName: raceProduct.name, slug: raceProduct.slug, sku: "RACE-1", size: "M", color: "Black", unitPrice: 1000, quantity: 1, lineTotal: 1000 }], shippingAddress, subtotal: 1000, shippingFee: 0, total: 1000, paymentMethod: "cod", paymentStatus: "pending", codCollectionStatus: "pending", orderStatus: "shipped" });
        const deliveredCod = await updateOrderStatus(String(codOrder._id), { status: "delivered" });
        assert.equal(deliveredCod?.paymentStatus, "paid");
        assert.equal(deliveredCod?.codCollectionStatus, "collected");
      } finally {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
      }
    },
  );
});
