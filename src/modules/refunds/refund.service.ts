import { Types } from "mongoose";
import { AppError } from "../../common/AppError.js";
import { razorpay } from "../../config/razorpay.js";
import { Order } from "../orders/order.model.js";
import { Payment } from "../payments/payment.model.js";
import { Refund } from "./refund.model.js";
import type { CreateRefundInput } from "./refund.validation.js";

/** Admin-initiated Razorpay refund. Amounts are INR paise; webhook confirms final state. */
export async function requestRefund(adminId: string, input: CreateRefundInput, idempotencyKey: string) {
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) throw AppError.badRequest("Send a valid Idempotency-Key", "INVALID_IDEMPOTENCY_KEY");
  const prior = await Refund.findOne({ orderId: input.orderId, idempotencyKey }).exec();
  if (prior) {
    if (prior.reason !== input.reason || (input.amount !== undefined && prior.amount !== input.amount)) throw AppError.conflict("Idempotency-Key was reused with a different refund request", "IDEMPOTENCY_KEY_REUSED");
    return prior;
  }
  const order = await Order.findById(input.orderId).exec();
  if (!order) throw AppError.notFound("Order not found", "ORDER_NOT_FOUND");
  if (order.paymentMethod !== "razorpay" || order.paymentStatus !== "paid") throw AppError.conflict("Only paid Razorpay orders can be refunded", "ORDER_NOT_REFUNDABLE");
  const payment = await Payment.findOne({ orderId: order._id, status: "captured", providerPaymentId: { $type: "string" } }).sort({ createdAt: -1 }).exec();
  if (!payment?.providerPaymentId) throw AppError.conflict("Captured payment details are unavailable", "PAYMENT_NOT_REFUNDABLE");
  // Backfill old documents safely until the migration is run everywhere.
  await Payment.updateOne({ _id: payment._id, refundedAmount: { $exists: false } }, { $set: { refundedAmount: 0 } }).exec();
  const currentPayment = await Payment.findById(payment._id).exec();
  if (!currentPayment) throw AppError.notFound("Payment not found", "PAYMENT_NOT_FOUND");
  const amount = input.amount ?? (currentPayment.amount - currentPayment.refundedAmount);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > currentPayment.amount) throw AppError.badRequest("Refund amount is invalid", "INVALID_REFUND_AMOUNT");

  // Reserve capacity and create the local refund record in ONE MongoDB transaction.
  // If the unique idempotency index wins a race, the transaction rolls back the
  // reservation too; this avoids decrementing another request's reservation.
  let refundId: Types.ObjectId | undefined;
  const reservationSession = await Order.startSession();
  try {
    await reservationSession.withTransaction(async () => {
      // Insert first inside the transaction so a concurrent duplicate key is
      // rejected before it can reserve capacity. If the reservation then fails,
      // the newly inserted refund record rolls back with the transaction.
      const created = await Refund.create([{
        orderId: order._id, paymentId: payment._id, requestedBy: adminId,
        idempotencyKey, amount, currency: payment.currency, reason: input.reason, status: "requested",
      }], { session: reservationSession });
      const reservation = await Payment.updateOne(
        { _id: currentPayment._id, status: "captured", refundedAmount: { $lte: currentPayment.amount - amount } },
        { $inc: { refundedAmount: amount } },
        { session: reservationSession },
      ).exec();
      if (reservation.modifiedCount !== 1) {
        throw AppError.conflict("Refund amount exceeds the remaining refundable amount", "INVALID_REFUND_AMOUNT");
      }
      const createdRefund = created[0];
      if (!createdRefund) throw new AppError(500, "Refund record was not created", "REFUND_CREATION_FAILED");
      refundId = createdRefund._id;
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000) {
      const raced = await Refund.findOne({ orderId: input.orderId, idempotencyKey }).exec();
      if (raced) {
        if (raced.reason !== input.reason || raced.amount !== amount) {
          throw AppError.conflict("Idempotency-Key was reused with a different refund request", "IDEMPOTENCY_KEY_REUSED");
        }
        return raced;
      }
    }
    throw error;
  } finally {
    await reservationSession.endSession();
  }
  if (!refundId) throw new AppError(500, "Refund reservation did not complete", "REFUND_RESERVATION_FAILED");
  const refund = await Refund.findById(refundId).exec();
  if (!refund) throw new AppError(500, "Refund record could not be reloaded", "REFUND_RESERVATION_FAILED");
  try {
    const providerRefund = await razorpay.payments.refund(payment.providerPaymentId, {
      amount,
      notes: { nextoOrderId: order._id.toString(), nextoRefundId: refund._id.toString(), reason: input.reason.slice(0, 200) },
    });
    refund.providerRefundId = providerRefund.id;
    refund.status = providerRefund.status === "processed" ? "processed" : "pending";
    await refund.save();
    if (refund.status === "processed") await applyRefundToOrder(order._id.toString(), payment._id.toString());
    return refund;
  } catch {
    // Provider outcome can be ambiguous. Keep reservation and record reconciliation; never release funds capacity on a timeout.
    refund.status = "requested";
    refund.failureCode = "PROVIDER_RESULT_UNKNOWN_RECONCILIATION_REQUIRED";
    await refund.save();
    throw new AppError(502, "The refund result is uncertain. Reconcile this request with Razorpay before retrying.", "REFUND_RECONCILIATION_REQUIRED");
  }
}

export async function applyRefundToOrder(orderId: string, paymentId: string) {
  const session = await Order.startSession();
  try {
    await session.withTransaction(async () => {
      const order = await Order.findById(orderId).session(session).exec();
      const payment = await Payment.findById(paymentId).session(session).exec();
      if (!order || !payment) return;
      const refunds = await Refund.aggregate([
        { $match: { paymentId: new Types.ObjectId(paymentId), status: "processed" } },
        { $group: { _id: null, amount: { $sum: "$amount" } } },
      ]).session(session).exec();
      const processedAmount = refunds[0]?.amount ?? 0;
      if (processedAmount >= payment.amount) {
        payment.status = "refunded";
        order.paymentStatus = "refunded";
      }
      await payment.save({ session });
      await order.save({ session });
    });
  } finally { await session.endSession(); }
}
