import { createHmac, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";

import { AppError } from "../../common/AppError.js";
import { env } from "../../config/env.js";
import { razorpay, fetchProviderPayment } from "../../config/razorpay.js";
import { Order, type OrderData } from "../orders/order.model.js";
import { Payment, type PaymentData } from "./payment.model.js";
import { Refund } from "../refunds/refund.model.js";
import { applyRefundToOrder } from "../refunds/refund.service.js";
import { PaymentIssue } from "../paymentIssues/paymentIssue.model.js";
import { logger } from "../../common/logger.js";

type RazorpayVerificationInput = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type PaymentResult = {
  success: boolean;
  message: string;
  orderId: string;
  paymentStatus: string;
  reconciliationRequired?: boolean;
};

export function shouldApplyPaymentFailure(
  paymentStatus: PaymentData["status"],
  orderPaymentStatus: OrderData["paymentStatus"],
  orderStatus: OrderData["orderStatus"],
): boolean {
  return (
    paymentStatus !== "captured" &&
    paymentStatus !== "refunded" &&
    orderPaymentStatus !== "paid" &&
    orderPaymentStatus !== "refunded" &&
    orderStatus !== "cancelled"
  );
}

function signaturesMatch(expected: string, received: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(received)) {
    return false;
  }

  const expectedBuffer = Buffer.from(expected, "hex");
  const receivedBuffer = Buffer.from(received, "hex");

  return (
    expectedBuffer.length === receivedBuffer.length &&
    timingSafeEqual(expectedBuffer, receivedBuffer)
  );
}

function validateObjectId(id: string, label: string): void {
  if (!mongoose.isValidObjectId(id)) {
    throw AppError.badRequest(`Invalid ${label}`);
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function getPaymentCheckoutResponse(
  orderId: string,
  providerOrderId: string,
  amount: number,
  currency: string,
) {
  return {
    keyId: env.RAZORPAY_KEY_ID,
    razorpayOrderId: providerOrderId,
    amount,
    currency,
    orderId,
  };
}

/**
 * Creates a Razorpay order for an existing Nexto order.
 * Amounts in this project are stored in paise, as Razorpay expects.
 */
export async function createRazorpayOrder(
  userId: string,
  input: { orderId: string },
) {
  validateObjectId(userId, "user ID");
  validateObjectId(input.orderId, "order ID");

  const order = await Order.findOne({
    _id: input.orderId,
    userId,
    paymentMethod: "razorpay",
  }).exec();

  if (!order) {
    throw AppError.notFound("Order not found");
  }

  if (order.orderStatus === "cancelled") {
    throw AppError.conflict("This order has been cancelled");
  }

  if (
    !order.paymentExpiresAt ||
    order.paymentExpiresAt.getTime() <= Date.now()
  ) {
    throw AppError.conflict(
      "This order's payment window has expired. Please create a new order.",
      "ORDER_PAYMENT_EXPIRED",
    );
  }

  if (order.paymentStatus === "paid") {
    throw AppError.conflict("This order has already been paid");
  }

  if (order.paymentStatus === "refunded") {
    throw AppError.conflict("This order has already been refunded");
  }

  if (order.paymentStatus === "failed") {
    throw AppError.conflict(
      "This payment attempt failed. Create a new order before retrying.",
    );
  }

  const amountInPaise = order.total;

  if (!Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) {
    throw AppError.badRequest("Order total is invalid for payment");
  }

  const existingPayment = await Payment.findOne({
    orderId: order._id,
    userId,
    status: { $in: ["created", "authorized"] },
  })
    .sort({ createdAt: -1 })
    .exec();

  if (existingPayment) {
    // Never reuse a stale/mismatched provider order for a different amount.
    if (
      existingPayment.amount !== amountInPaise ||
      existingPayment.currency !== "INR" ||
      !existingPayment.providerOrderId
    ) {
      throw AppError.conflict(
        "The existing payment does not match this order. Please contact support.",
        "PAYMENT_ORDER_MISMATCH",
      );
    }

    return getPaymentCheckoutResponse(
      order._id.toString(),
      existingPayment.providerOrderId,
      existingPayment.amount,
      existingPayment.currency,
    );
  }

  // There is no distributed transaction between Razorpay and MongoDB.
  // The unique index on active Payment records must prevent duplicate active
  // records. If concurrent requests create two provider orders, one may remain
  // unused at Razorpay; reconcile such records operationally.
  const providerOrder = await razorpay.orders.create({
    amount: amountInPaise,
    currency: "INR",
    receipt: order._id.toString(),
    notes: {
      nextoOrderId: order._id.toString(),
      userId,
    },
  });

  try {
    await Payment.create({
      orderId: order._id,
      userId: order.userId,
      provider: "razorpay",
      providerOrderId: providerOrder.id,
      amount: amountInPaise,
      currency: "INR",
      status: "created",
    });
  } catch (error: unknown) {
    if (isDuplicateKeyError(error)) {
      const winningPayment = await Payment.findOne({
        orderId: order._id,
        userId,
        status: { $in: ["created", "authorized"] },
      })
        .sort({ createdAt: -1 })
        .exec();

      if (winningPayment) {
        if (
          winningPayment.amount !== amountInPaise ||
          winningPayment.currency !== "INR" ||
          !winningPayment.providerOrderId
        ) {
          throw AppError.conflict(
            "The existing payment does not match this order. Please contact support.",
            "PAYMENT_ORDER_MISMATCH",
          );
        }

        return getPaymentCheckoutResponse(
          order._id.toString(),
          winningPayment.providerOrderId,
          winningPayment.amount,
          winningPayment.currency,
        );
      }
    }

    throw error;
  }

  return getPaymentCheckoutResponse(
    order._id.toString(),
    providerOrder.id,
    amountInPaise,
    "INR",
  );
}

/**
 * Verifies the client signature, fetches the payment from Razorpay, then
 * updates payment/order state transactionally.
 */
export async function verifyRazorpayPayment(
  userId: string,
  input: RazorpayVerificationInput,
): Promise<PaymentResult> {
  validateObjectId(userId, "user ID");

  const razorpayOrderId = input.razorpay_order_id?.trim();
  const razorpayPaymentId = input.razorpay_payment_id?.trim();
  const razorpaySignature = input.razorpay_signature?.trim();

  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    throw AppError.badRequest("Missing Razorpay payment verification details");
  }

  const payment = await Payment.findOne({
    providerOrderId: razorpayOrderId,
    userId,
    provider: "razorpay",
  }).exec();

  if (!payment) {
    throw AppError.notFound("Payment record not found");
  }

  const expectedSignature = createHmac("sha256", env.RAZORPAY_KEY_SECRET)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");

  if (!signaturesMatch(expectedSignature, razorpaySignature)) {
    throw AppError.badRequest("Invalid payment signature");
  }

  // Client data alone is not trusted; check the payment directly with Razorpay.
  const providerPayment = await fetchProviderPayment(razorpayPaymentId);

  if (
    providerPayment.order_id !== payment.providerOrderId ||
    providerPayment.amount !== payment.amount ||
    providerPayment.currency !== payment.currency
  ) {
    throw AppError.badRequest("Payment details do not match the order");
  }

  if (
    providerPayment.status !== "captured" &&
    providerPayment.status !== "failed"
  ) {
    const order = await Order.findById(payment.orderId).exec();

    if (!order) {
      throw AppError.notFound("Associated order not found");
    }

    return {
      success: false,
      message: "Payment is not captured yet",
      orderId: order._id.toString(),
      paymentStatus: order.paymentStatus,
    };
  }

  const session = await mongoose.startSession();

  try {
    let result: PaymentResult | undefined;

    await session.withTransaction(async () => {
      const currentPayment = await Payment.findById(payment._id)
        .session(session)
        .exec();

      if (!currentPayment) {
        throw AppError.notFound("Payment record not found");
      }

      const order = await Order.findById(currentPayment.orderId)
        .session(session)
        .exec();

      if (!order) {
        throw AppError.notFound("Associated order not found");
      }

      if (
        currentPayment.status === "refunded" ||
        order.paymentStatus === "refunded"
      ) {
        result = {
          success: false,
          message: "Payment is already refunded",
          orderId: order._id.toString(),
          paymentStatus: order.paymentStatus,
          reconciliationRequired: true,
        };
        return;
      }

      if (providerPayment.status === "captured") {
        const otherCapturedPayment = await Payment.findOne({
          orderId: order._id,
          status: "captured",
          _id: { $ne: currentPayment._id },
        })
          .session(session)
          .exec();

        currentPayment.status = "captured";
        currentPayment.providerPaymentId = razorpayPaymentId;

        const cancelledOrder = order.orderStatus === "cancelled";
        if (!cancelledOrder && !otherCapturedPayment) {
          order.paymentStatus = "paid";
        }

        await currentPayment.save({ session });
        await order.save({ session });

        const reconciliationRequired =
          cancelledOrder || Boolean(otherCapturedPayment);

        result = {
          success: !reconciliationRequired,
          message: cancelledOrder
            ? "Payment captured after cancellation; reconciliation is required"
            : otherCapturedPayment
              ? "Another payment was already captured; reconciliation is required"
              : "Payment verified successfully",
          orderId: order._id.toString(),
          paymentStatus: order.paymentStatus,
          ...(reconciliationRequired ? { reconciliationRequired: true } : {}),
        };
        return;
      }

      // A delayed failure must never downgrade an order that is already paid or cancelled.
      if (
        shouldApplyPaymentFailure(
          currentPayment.status,
          order.paymentStatus,
          order.orderStatus,
        )
      ) {
        currentPayment.status = "failed";
        currentPayment.providerPaymentId = razorpayPaymentId;
        order.paymentStatus = "failed";

        await currentPayment.save({ session });
        await order.save({ session });
      } else {
        // Status is already terminal (captured/refunded/paid/cancelled) —
        // do not overwrite with a delayed failure event. Log for audit only.
        logger.warn("late_payment_failure_ignored", { paymentId: String(currentPayment._id), paymentStatus: currentPayment.status, orderPaymentStatus: order.paymentStatus });
      }

      result = {
        success: false,
        message: "Razorpay reports that this payment failed",
        orderId: order._id.toString(),
        paymentStatus: order.paymentStatus,
      };
    });

    if (!result) {
      throw new AppError(
        500,
        "Payment verification did not complete",
        "PAYMENT_VERIFICATION_FAILED",
      );
    }

    if (result.reconciliationRequired) {
      const issueType = result.message.startsWith("Another payment") ? "duplicate_capture" : "late_capture";
      await PaymentIssue.updateOne(
        { dedupeKey: `verify:${String(payment._id)}:${razorpayPaymentId}:${issueType}` },
        { $setOnInsert: {
          dedupeKey: `verify:${String(payment._id)}:${razorpayPaymentId}:${issueType}`,
          type: issueType,
          orderId: payment.orderId,
          paymentId: payment._id,
          providerOrderId: razorpayOrderId,
          providerPaymentId: razorpayPaymentId,
          amount: providerPayment.amount,
          currency: providerPayment.currency,
          description: result.message,
        } },
        { upsert: true },
      ).exec();
      logger.error("payment_reconciliation_required", { orderId: String(payment.orderId), paymentId: String(payment._id), providerPaymentId: razorpayPaymentId });
    }
    return result;
  } finally {
    await session.endSession();
  }
}

type RazorpayWebhookEvent = {
  event?: string;
  payload?: {
    payment?: {
      entity?: { id?: string; order_id?: string; amount?: number; currency?: string };
    };
    refund?: {
      entity?: { id?: string; payment_id?: string; amount?: number; status?: string; notes?: Record<string, string> };
    };
  };
};

/**
 * Processes Razorpay payment webhooks.
 * `rawBody` must be the original request bytes captured before JSON parsing.
 */
export async function processRazorpayWebhook(
  rawBody: Buffer,
  signature: string,
  eventId: string,
) {
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
    throw AppError.badRequest("Missing webhook request body");
  }

  const normalizedSignature = signature?.trim();
  const normalizedEventId = eventId?.trim();

  if (!normalizedSignature) {
    throw AppError.badRequest("Missing Razorpay webhook signature");
  }

  if (!normalizedEventId || normalizedEventId.length > 200) {
    throw AppError.badRequest("Invalid webhook event ID");
  }

  const expectedSignature = createHmac(
    "sha256",
    env.RAZORPAY_WEBHOOK_SECRET,
  )
    .update(rawBody)
    .digest("hex");

  if (!signaturesMatch(expectedSignature, normalizedSignature)) {
    throw AppError.badRequest("Invalid Razorpay webhook signature");
  }

  let event: RazorpayWebhookEvent;

  try {
    event = JSON.parse(rawBody.toString("utf8")) as RazorpayWebhookEvent;
  } catch {
    throw AppError.badRequest("Invalid webhook JSON");
  }

  if (event.event === "refund.processed" || event.event === "refund.failed") {
    const providerRefund = event.payload?.refund?.entity;
    if (!providerRefund?.id) throw AppError.badRequest("Incomplete refund webhook payload");
    const refund = await Refund.findOne({ $or: [ { providerRefundId: providerRefund.id }, ...(providerRefund.notes?.nextoRefundId ? [{ _id: providerRefund.notes.nextoRefundId }] : []) ] }).exec();
    if (!refund) {
      await PaymentIssue.updateOne({ providerEventId: normalizedEventId }, { $setOnInsert: {
        type: "payment_refund_mismatch", providerEventId: normalizedEventId,
        providerPaymentId: providerRefund.payment_id ?? "", amount: providerRefund.amount ?? 0,
        description: "Refund webhook arrived before the local refund record/provider ID was available.",
      } }, { upsert: true }).exec();
      logger.error("refund_webhook_without_local_record", { providerRefundId: providerRefund.id, eventId: normalizedEventId });
      return { received: true, reconciliationRequired: true };
    }
    if (refund.webhookEventIds.includes(normalizedEventId)) return { received: true, duplicate: true };
    const previousStatus = refund.status;
    refund.webhookEventIds.push(normalizedEventId);
    refund.providerRefundId = providerRefund.id;

    // A delayed refund.failed event must never downgrade a refund already
    // confirmed as processed. Also keep the amount reserved on failure until
    // provider state is reconciled: releasing on a possibly out-of-order event
    // can allow a second refund to exceed the captured amount.
    if (previousStatus === "processed" && event.event === "refund.failed") {
      await refund.save();
      await PaymentIssue.updateOne(
        { providerEventId: normalizedEventId },
        { $setOnInsert: {
          type: "payment_refund_mismatch", providerEventId: normalizedEventId,
          orderId: refund.orderId, paymentId: refund.paymentId,
          providerPaymentId: providerRefund.payment_id ?? "", amount: providerRefund.amount ?? refund.amount,
          description: "Out-of-order refund.failed event received after refund was processed; provider reconciliation required.",
        } },
        { upsert: true },
      ).exec();
      logger.error("out_of_order_refund_failure_event", { refundId: String(refund._id), eventId: normalizedEventId });
      return { received: true, reconciliationRequired: true };
    }

    refund.status = event.event === "refund.processed" ? "processed" : "failed";
    if (refund.status === "failed") {
      refund.failureCode = "PROVIDER_REFUND_FAILED_RECONCILIATION_REQUIRED";
      await PaymentIssue.updateOne(
        { providerEventId: normalizedEventId },
        { $setOnInsert: {
          type: "payment_refund_mismatch", providerEventId: normalizedEventId,
          orderId: refund.orderId, paymentId: refund.paymentId,
          providerPaymentId: providerRefund.payment_id ?? "", amount: providerRefund.amount ?? refund.amount,
          description: "Refund failed event received. Refund capacity remains reserved until provider state is reconciled.",
        } },
        { upsert: true },
      ).exec();
    }
    await refund.save();
    if (refund.status === "processed") await applyRefundToOrder(String(refund.orderId), String(refund.paymentId));
    return { received: true, ...(refund.status === "failed" ? { reconciliationRequired: true } : {}) };
  }

  if (event.event !== "payment.captured" && event.event !== "payment.failed" && event.event !== "payment.authorized") {
    return { received: true, ignored: true };
  }

  const providerPayment = event.payload?.payment?.entity;

  if (
    !providerPayment?.id ||
    !providerPayment.order_id ||
    !Number.isSafeInteger(providerPayment.amount) ||
    providerPayment.amount! < 0 ||
    !providerPayment.currency
  ) {
    throw AppError.badRequest("Incomplete payment webhook payload");
  }

  const providerPaymentId = providerPayment.id;
  const providerOrderId = providerPayment.order_id;
  const providerAmount = providerPayment.amount;
  const providerCurrency = providerPayment.currency;
  const eventType = event.event;

  const existingPayment = await Payment.findOne({
    providerOrderId,
    provider: "razorpay",
  }).exec();

  if (!existingPayment) {
    // Persist the anomaly before acknowledging. Provider retries alone are not a durable reconciliation strategy.
    await PaymentIssue.updateOne({ providerEventId: normalizedEventId }, { $setOnInsert: {
      type: "missing_payment_record",
      providerEventId: normalizedEventId,
      providerOrderId,
      providerPaymentId,
      amount: providerAmount,
      currency: providerCurrency,
      description: "Razorpay webhook arrived without a matching local Payment record; manual/provider reconciliation required.",
    } }, { upsert: true }).exec();
    logger.error("payment_webhook_without_local_record", { providerOrderId, providerPaymentId, eventId: normalizedEventId });
    return { received: true, reconciliationRequired: true };
  }

  if (
    providerAmount !== existingPayment.amount ||
    providerCurrency !== existingPayment.currency
  ) {
    throw AppError.badRequest("Webhook amount or currency mismatch");
  }

  const session = await mongoose.startSession();

  try {
    let result: {
      received: boolean;
      duplicate?: boolean;
      reconciliationRequired?: boolean;
      ignored?: boolean;
    } = { received: true };

    await session.withTransaction(async () => {
      const payment = await Payment.findById(existingPayment._id)
        .session(session)
        .exec();

      if (!payment) {
        throw AppError.notFound("Payment record not found");
      }

      if (payment.webhookEventIds.includes(normalizedEventId)) {
        result = { received: true, duplicate: true };
        return;
      }

      const order = await Order.findById(payment.orderId)
        .session(session)
        .exec();

      if (!order) {
        throw AppError.notFound("Associated order not found");
      }

      if (
        providerOrderId !== payment.providerOrderId ||
        providerAmount !== payment.amount ||
        providerCurrency !== payment.currency
      ) {
        throw AppError.badRequest("Webhook payment details do not match");
      }

      let reconciliationRequired = false;

      if (eventType === "payment.authorized") {
        if (payment.status !== "captured" && payment.status !== "refunded") {
          payment.status = "authorized";
          payment.providerPaymentId = providerPaymentId;
        }
        if (order.orderStatus === "cancelled") reconciliationRequired = true;
      } else if (eventType === "payment.captured") {
        if (
          payment.status === "refunded" ||
          order.paymentStatus === "refunded"
        ) {
          reconciliationRequired = true;
        } else {
          const otherCapturedPayment = await Payment.findOne({
            orderId: order._id,
            status: "captured",
            _id: { $ne: payment._id },
          })
            .session(session)
            .exec();

          payment.status = "captured";
          payment.providerPaymentId = providerPaymentId;

          if (order.orderStatus === "cancelled" || otherCapturedPayment) {
            reconciliationRequired = true;
          } else {
            order.paymentStatus = "paid";
          }
        }
      } else {
        // Never let a delayed failure overwrite a successful capture/payment.
        if (
          shouldApplyPaymentFailure(
            payment.status,
            order.paymentStatus,
            order.orderStatus,
          )
        ) {
          payment.status = "failed";
          payment.providerPaymentId = providerPaymentId;
          order.paymentStatus = "failed";
        }
      }

      if (!payment.webhookEventIds.includes(normalizedEventId)) {
        payment.webhookEventIds.push(normalizedEventId);
      }

      await payment.save({ session });
      await order.save({ session });

      result = {
        received: true,
        ...(reconciliationRequired ? { reconciliationRequired: true } : {}),
      };
    });

    if (result.reconciliationRequired) {
      // Webhook delivery is at-least-once. A repeated event must not fail merely
      // because the incident row for its providerEventId already exists.
      // The unique providerEventId index makes this upsert safe under races.
      const issueType = eventType === "payment.authorized"
        ? "authorized_after_cancel"
        : "duplicate_capture";
      await PaymentIssue.updateOne(
        { providerEventId: normalizedEventId },
        {
          $setOnInsert: {
            type: issueType,
            providerEventId: normalizedEventId,
            orderId: existingPayment.orderId,
            paymentId: existingPayment._id,
            providerOrderId,
            providerPaymentId,
            amount: providerAmount,
            currency: providerCurrency,
            description: eventType === "payment.authorized"
              ? "Payment authorization conflicts with the current order/payment state."
              : "Captured payment conflicts with the current order/payment state.",
          },
        },
        { upsert: true },
      ).exec();
      logger.error("payment_webhook_reconciliation_required", { orderId: String(existingPayment.orderId), providerPaymentId, eventId: normalizedEventId });
    }
    return result;
  } finally {
    await session.endSession();
  }
}
