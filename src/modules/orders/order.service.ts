import { createHash } from "node:crypto";
import { Types } from "mongoose";
import { AppError } from "../../common/AppError.js";
import { logger } from "../../common/logger.js";
import { User } from "../users/user.model.js";
import { Cart } from "../cart/cart.model.js";
import { Product } from "../products/product.model.js";
import { getEffectivePrice, storefrontAvailability } from "../products/product.service.js";
import { Order, type OrderStatus } from "./order.model.js";
import { fetchProviderOrderPayments } from "../../config/razorpay.js";
import { Payment } from "../payments/payment.model.js";
import {
  releaseCouponRedemption,
  reserveCouponRedemption,
} from "../coupons/coupon.service.js";
import { getCheckoutPolicy } from "../admin/adminSettings.service.js";
import { calculateCheckoutShippingFee } from "./shipping.js";
import { assertOrderFulfillmentAllowed } from "./orderStatus.js";
import type { CreateOrderInput } from "./order.validation.js";

import type {
  AdminOrderListInput,
  UpdateOrderStatusInput,
  UpdateOrderTrackingInput,
} from "./order.validation.js";

function validateObjectId(id: string, label: "order" | "user"): void {
  if (!/^[a-f\d]{24}$/i.test(id)) {
    throw AppError.badRequest(
      `Invalid ${label} ID`,
      label === "order" ? "INVALID_ORDER_ID" : "INVALID_USER_ID",
    );
  }
}


export async function createOrder(
  userId: string,
  input: CreateOrderInput,
  idempotencyKey?: string,
) {
  if (idempotencyKey !== undefined && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
    throw AppError.badRequest("Idempotency-Key must be 16-128 safe characters", "INVALID_IDEMPOTENCY_KEY");
  }
  const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  if (idempotencyKey) {
    const prior = await Order.findOne({ userId: new Types.ObjectId(userId), idempotencyKey }).exec();
    if (prior) {
      if (prior.idempotencyRequestHash !== requestHash) {
        throw AppError.conflict("This Idempotency-Key was already used with a different checkout request", "IDEMPOTENCY_KEY_REUSED");
      }
      return prior;
    }
  }
  const policy = await getCheckoutPolicy();
  if (!policy.paymentMethods[input.paymentMethod]) {
    throw AppError.badRequest("This payment method is currently unavailable", "PAYMENT_METHOD_DISABLED");
  }

  const session = await Order.startSession();
  let createdOrderId: Types.ObjectId | undefined;

  try {
    await session.withTransaction(async () => {
      const cart = await Cart.findOne({
        userId: new Types.ObjectId(userId),
      }).session(session);

      if (!cart || cart.items.length === 0) {
        throw new AppError(400, "Your cart is empty", "EMPTY_CART");
      }

      const orderItems = [];
      let subtotal = 0;
      const availability = storefrontAvailability();

      for (const cartItem of cart.items) {
        const product = await Product.findOne({
          _id: cartItem.productId,
          ...availability,
        }).session(session);

        if (!product) {
          throw new AppError(
            400,
            "A product in your cart is no longer available",
            "PRODUCT_UNAVAILABLE"
          );
        }

        const variant = product.variants.find(
          (item) =>
            item.sku.toUpperCase() === cartItem.sku.toUpperCase()
        );

        if (!variant) {
          throw new AppError(
            400,
            `Variant ${cartItem.sku} is no longer available`,
            "VARIANT_UNAVAILABLE"
          );
        }

        if (variant.stock < cartItem.quantity) {
          throw new AppError(
            409,
            `Insufficient stock for ${product.name}. Available: ${variant.stock}`,
            "INSUFFICIENT_STOCK"
          );
        }

        const stockUpdate = await Product.updateOne(
          {
            _id: product._id,
            ...availability,
            variants: {
              $elemMatch: {
                sku: variant.sku,
                stock: { $gte: cartItem.quantity },
              },
            },
          },
          {
            $inc: {
              "variants.$.stock": -cartItem.quantity,
            },
          },
          { session }
        );

        if (stockUpdate.modifiedCount !== 1) {
          throw new AppError(
            409,
            `Stock changed while checking out ${product.name}. Please try again.`,
            "STOCK_CHANGED"
          );
        }

        const unitPrice = variant.pricePaise ?? getEffectivePrice(product);
        const lineTotal = unitPrice * cartItem.quantity;
        subtotal += lineTotal;

        orderItems.push({
          productId: product._id,
          productName: product.name,
          slug: product.slug,
          sku: variant.sku,
          size: variant.size,
          color: variant.color,
          imageUrl: variant.images?.[0]?.url ?? product.images[0]?.url ?? "",
          ...(variant.weightGrams !== undefined ? { weightGrams: variant.weightGrams } : {}),
          unitPrice,
          quantity: cartItem.quantity,
          lineTotal,
        });
      }

      const shippingFee = calculateCheckoutShippingFee(subtotal, input.shippingAddress.country, policy.zones);
      const couponRedemption = input.couponCode
        ? await reserveCouponRedemption(
            userId,
            input.couponCode,
            subtotal,
            session,
          )
        : undefined;
      const discount = couponRedemption?.discount ?? 0;
      const total = subtotal + shippingFee - discount;

      // Razorpay orders expire after 15 minutes.
      // COD orders do not need an online-payment expiry.
      const paymentExpiresAt =
        input.paymentMethod === "razorpay"
          ? new Date(Date.now() + 15 * 60 * 1000)
          : undefined;

      const [order] = await Order.create(
        [
          {
            userId: new Types.ObjectId(userId),
            ...(idempotencyKey ? { idempotencyKey, idempotencyRequestHash: requestHash } : {}),
            items: orderItems,
            shippingAddress: input.shippingAddress,
            subtotal,
            shippingFee,
            total,
            discount,
            ...(couponRedemption
              ? {
                  couponId: couponRedemption.couponId,
                  couponCode: couponRedemption.code,
                }
              : {}),
            paymentMethod: input.paymentMethod,
            paymentStatus: "pending",
            codCollectionStatus: input.paymentMethod === "cod" ? "pending" : "not_applicable",
            orderStatus: "placed",
            timeline: [{
              type: "status",
              status: "placed",
              note: "Order placed",
              actorUserId: new Types.ObjectId(userId),
              createdAt: new Date(),
            }],
            ...(paymentExpiresAt ? { paymentExpiresAt } : {}),
          },
        ],
        { session }
      );

      if (!order) {
        throw new AppError(
          500,
          "Could not create order",
          "ORDER_CREATION_FAILED"
        );
      }

      createdOrderId = order._id;

      cart.items.splice(0, cart.items.length);
      await cart.save({ session });
    });

    if (!createdOrderId) {
      throw new AppError(
        500,
        "Order was not created",
        "ORDER_CREATION_FAILED"
      );
    }

    const order = await Order.findOne({
      _id: createdOrderId,
      userId: new Types.ObjectId(userId),
    }).exec();

    if (!order) {
      throw new AppError(
        500,
        "Order could not be retrieved",
        "ORDER_NOT_FOUND"
      );
    }

    return order;
  } catch (error: unknown) {
    // Concurrent retries can both pass the initial lookup. The unique index
    // makes the losing transaction abort, including its inventory changes.
    const duplicate = typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;
    if (duplicate && idempotencyKey) {
      const prior = await Order.findOne({ userId: new Types.ObjectId(userId), idempotencyKey }).exec();
      if (prior && prior.idempotencyRequestHash === requestHash) return prior;
      if (prior) throw AppError.conflict("This Idempotency-Key was already used with a different checkout request", "IDEMPOTENCY_KEY_REUSED");
    }
    throw error;
  } finally {
    await session.endSession();
  }
}


export async function getMyOrders(userId: string, page = 1, limit = 20) {
  validateObjectId(userId, "user");
  const safePage = Math.max(1, page);
  const safeLimit = Math.min(50, Math.max(1, limit));
  const skip = (safePage - 1) * safeLimit;
  const userObjectId = new Types.ObjectId(userId);

  const [orders, total] = await Promise.all([
    Order.find({ userId: userObjectId })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(safeLimit)
      .exec(),
    Order.countDocuments({ userId: userObjectId }).exec(),
  ]);

  return {
    orders,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}


export async function getMyOrderById(
  userId: string,
  orderId: string,
) {
  validateObjectId(orderId, "order");
  validateObjectId(userId, "user");

  const order = await Order.findOne({
    _id: new Types.ObjectId(orderId),
    userId: new Types.ObjectId(userId),
  }).exec();

  if (!order) {
    throw AppError.notFound(
      "Order not found",
      "ORDER_NOT_FOUND",
    );
  }

  return order;
}



export async function getAllOrders(input: AdminOrderListInput) {
  const filter: Record<string, unknown> = {};
  if (input.status) filter.orderStatus = input.status;
  if (input.paymentStatus) filter.paymentStatus = input.paymentStatus;
  if (input.createdFrom || input.createdTo) {
    const createdAt: Record<string, Date> = {};
    if (input.createdFrom) createdAt.$gte = new Date(`${input.createdFrom}T00:00:00.000Z`);
    if (input.createdTo) {
      const endDate = new Date(`${input.createdTo}T00:00:00.000Z`);
      endDate.setUTCDate(endDate.getUTCDate() + 1);
      createdAt.$lt = endDate;
    }
    filter.createdAt = createdAt;
  }
  if (input.search) {
    const search = input.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const expression = new RegExp(search, "i");
    const userIds = await User.find({
      $or: [{ name: expression }, { email: expression }],
    }).distinct("_id").exec();
    const searchable: Record<string, unknown>[] = [
      { "shippingAddress.fullName": expression },
      { "shippingAddress.phone": expression },
      { "shippingAddress.postalCode": expression },
      { couponCode: expression },
      { "items.sku": expression },
      { "items.productName": expression },
    ];
    if (userIds.length) searchable.push({ userId: { $in: userIds } });
    if (Types.ObjectId.isValid(input.search)) {
      searchable.push({ _id: new Types.ObjectId(input.search) });
    }
    filter.$or = searchable;
  }

  const skip = (input.page - 1) * input.limit;

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .populate("userId", "name email")
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(input.limit)
      .exec(),
    Order.countDocuments(filter).exec(),
  ]);

  return {
    orders,
    pagination: {
      page: input.page,
      limit: input.limit,
      total,
      totalPages: Math.ceil(total / input.limit),
    },
  };
}

export async function getAdminOrders(
  page = 1,
  limit = 20,
) {
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new AppError(
      400,
      "Invalid pagination parameters",
      "INVALID_PAGINATION",
    );
  }

  const skip = (page - 1) * limit;

  const [orders, total] = await Promise.all([
    Order.find({})
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),

    Order.countDocuments({}).exec(),
  ]);

  return {
    orders,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}


export async function getAdminOrderById(orderId: string) {
  if (!Types.ObjectId.isValid(orderId)) {
    throw new AppError(
      400,
      "Invalid order ID",
      "INVALID_ORDER_ID",
    );
  }

  const order = await Order.findById(orderId).lean().exec();

  if (!order) {
    throw new AppError(
      404,
      "Order not found",
      "ORDER_NOT_FOUND",
    );
  }

  return order;
}

export async function updateOrderStatus(
  orderId: string,
  input: UpdateOrderStatusInput,
  actorUserId?: string,
) {
  validateObjectId(orderId, "order");

  const session = await Order.startSession();

  try {
    let updatedOrderId: Types.ObjectId | undefined;

    await session.withTransaction(async () => {
      const order = await Order.findById(orderId).session(session).exec();

      if (!order) {
        throw AppError.notFound("Order not found", "ORDER_NOT_FOUND");
      }

      const currentStatus = order.orderStatus;
      const nextStatus = input.status;


      const allowedTransitions: Record<string, string[]> = {
        placed: ["processing", "cancelled"],
        processing: ["shipped", "cancelled"],
        shipped: ["delivered"],
        delivered: [],
        cancelled: [],
      };


      if (currentStatus === nextStatus) {
        throw AppError.badRequest(
          "Order already has this status",
          "ORDER_STATUS_UNCHANGED",
        );
      }

      if (!allowedTransitions[currentStatus]?.includes(nextStatus)) {
        throw AppError.conflict(
          `Cannot change order status from ${currentStatus} to ${nextStatus}`,
          "INVALID_ORDER_STATUS_TRANSITION",
        );
      }


      // Evaluate current payment state inside the same transaction as the status update.
      assertOrderFulfillmentAllowed(order.paymentMethod, order.paymentStatus, nextStatus);

      if (nextStatus === "cancelled") {
        if (order.paymentStatus === "paid") {
          throw AppError.conflict(
            "Paid orders require the refund workflow before cancellation",
            "REFUND_REQUIRED",
          );
        }

        if (order.inventoryReleasedAt) {
          throw AppError.conflict(
            "Stock has already been released for this order",
            "INVENTORY_ALREADY_RELEASED",
          );
        }

        if (order.couponId) {
          await releaseCouponRedemption(
            String(order.couponId),
            String(order.userId),
            session,
          );
        }

        for (const item of order.items) {
          const stockUpdate = await Product.updateOne(
            {
              _id: item.productId,
              variants: { $elemMatch: { sku: item.sku } },
            },
            { $inc: { "variants.$.stock": item.quantity } },
            { session },
          );

          if (stockUpdate.modifiedCount !== 1) {
            throw AppError.conflict(
              `Could not restore stock for SKU ${item.sku}`,
              "STOCK_RESTORATION_FAILED",
            );
          }
        }

        order.inventoryReleasedAt = new Date();
      }

      order.orderStatus = nextStatus as OrderStatus;
      order.timeline.push({
        type: "status",
        status: nextStatus as OrderStatus,
        note: input.cancellationReason ?? "",
        ...(actorUserId ? { actorUserId: new Types.ObjectId(actorUserId) } : {}),
        createdAt: new Date(),
      });
      if (nextStatus === "delivered" && order.paymentMethod === "cod") {
        // Delivery confirmation is the cash-collection event in the current OMS.
        // A later courier reconciliation may transition collected -> remitted.
        order.paymentStatus = "paid";
        order.codCollectionStatus = "collected";
      }
      await order.save({ session });
      updatedOrderId = order._id;
    });

    if (!updatedOrderId) {
      throw new AppError(
        500,
        "Order status could not be updated",
        "ORDER_UPDATE_FAILED",
      );
    }

    return await Order.findById(updatedOrderId).exec();
  } finally {
    await session.endSession();
  }
}

export async function updateOrderTracking(
  orderId: string,
  input: UpdateOrderTrackingInput,
  actorUserId: string,
) {
  validateObjectId(orderId, "order");
  const timestamp = new Date();
  const order = await Order.findOneAndUpdate(
    { _id: orderId, orderStatus: { $nin: ["cancelled", "delivered"] } },
    {
      $set: { carrier: input.carrier, trackingNumber: input.trackingNumber },
      $push: {
        timeline: {
          type: "tracking",
          note: `${input.carrier}: ${input.trackingNumber}`,
          actorUserId: new Types.ObjectId(actorUserId),
          createdAt: timestamp,
        },
      },
    },
    { new: true, runValidators: true },
  ).exec();
  if (!order) {
    const exists = await Order.exists({ _id: orderId });
    if (!exists) throw AppError.notFound("Order not found", "ORDER_NOT_FOUND");
    throw AppError.conflict(
      "Tracking cannot be changed for a cancelled or delivered order",
      "ORDER_TRACKING_LOCKED",
    );
  }
  return order;
}

/**
 * Expires unpaid Razorpay orders after checking the provider first.
 * If Razorpay's status cannot be confirmed, this run leaves the order alone.
 */
export async function expireUnpaidRazorpayOrders(): Promise<number> {
  const now = new Date();

  const candidates = await Order.find({
    paymentMethod: "razorpay",
    paymentStatus: { $in: ["pending", "failed"] },
    orderStatus: "placed",
    paymentExpiresAt: { $lte: now },
    inventoryReleasedAt: { $exists: false },
  })
    .select("_id")
    .limit(100)
    .lean()
    .exec();

  let expiredCount = 0;

  for (const candidate of candidates) {
    try {
      const payment = await Payment.findOne({ orderId: candidate._id }).exec();

      // No local payment record means checkout creation was not recorded.
      // Payment creation must also reject orders past paymentExpiresAt.
      if (payment) {
        if (["captured", "authorized", "refunded"].includes(payment.status)) {
          continue;
        }

        // Query Razorpay directly. If the provider is unavailable, do not
        // release inventory based on uncertain payment information.
        const providerResult = await fetchProviderOrderPayments(
          payment.providerOrderId,
        );
        const providerPayments = providerResult.items ?? [];
        const hasUnresolvedPayment = providerPayments.some(
          (providerPayment) => providerPayment.status !== "failed",
        );

        if (hasUnresolvedPayment) continue;
      }


      const session = await Order.startSession();
      let expiredThisOrder = false;

      try {
        await session.withTransaction(async () => {
          // Reset on every transaction retry.
          expiredThisOrder = false;

          const order = await Order.findOne({
            _id: candidate._id,
            paymentMethod: "razorpay",
            paymentStatus: { $in: ["pending", "failed"] },
            orderStatus: "placed",
            paymentExpiresAt: { $lte: new Date() },
            inventoryReleasedAt: { $exists: false },
          })
            .session(session)
            .exec();

          if (!order) return;

          // Recheck payment state inside the transaction.
          const capturedPayment = await Payment.exists({
            orderId: order._id,
            status: { $in: ["captured", "authorized", "refunded"] },
          }).session(session);

          if (capturedPayment) return;

          order.orderStatus = "cancelled";
          order.paymentStatus = "failed";
          order.inventoryReleasedAt = new Date();
          if (order.couponId) {
            await releaseCouponRedemption(
              String(order.couponId),
              String(order.userId),
              session,
            );
          }
          await order.save({ session });

          for (const item of order.items) {
            const stockUpdate = await Product.updateOne(
              {
                _id: item.productId,
                variants: { $elemMatch: { sku: item.sku } },
              },
              { $inc: { "variants.$.stock": item.quantity } },
              { session },
            );

            if (stockUpdate.modifiedCount !== 1) {
              throw AppError.conflict(
                `Could not release stock for SKU ${item.sku}`,
                "STOCK_RELEASE_FAILED",
              );
            }
          }

          await Payment.updateMany(
            {
              orderId: order._id,
              status: { $in: ["created", "failed"] },
            },
            { $set: { status: "failed" } },
            { session },
          );

          // Count this order only after the transaction commits.
          expiredThisOrder = true;
        });

        if (expiredThisOrder) {
          expiredCount += 1;
        }
      } finally {
        await session.endSession();
      }
    } catch (error) {
      // Keep this order reserved and retry next run if provider/database checks fail.
      logger.error("unpaid_order_expiry_item_failed", { orderId: String(candidate._id), message: error instanceof Error ? error.message : "unknown" });
    }
  }

  return expiredCount;
}
