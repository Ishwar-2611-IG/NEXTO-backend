
import { Schema, model, Types, type InferSchemaType } from "mongoose";

const paymentSchema = new Schema(
  {
    orderId: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    provider: { type: String, enum: ["razorpay"], required: true },
    providerOrderId: { type: String, required: true, unique: true, trim: true },
    providerPaymentId: { type: String, trim: true, default: undefined },
    // Amounts are stored in paise, matching Razorpay's API and webhook payloads.
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, required: true, default: "INR", uppercase: true },
    // Includes pending provider refunds so concurrent requests cannot over-refund.
    refundedAmount: { type: Number, required: true, min: 0, default: 0, validate: Number.isSafeInteger },
    status: {
      type: String,
      enum: ["created", "authorized", "captured", "failed", "refunded"],
      required: true,
      default: "created",
    },
    webhookEventIds: { type: [String], default: [] },
  },
  { timestamps: true, versionKey: false },
);

// Allows only one created/authorized payment per order.
paymentSchema.index(
  { orderId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ["created", "authorized"] } },
  },
);

paymentSchema.index({ userId: 1, createdAt: -1 });

export type PaymentData = InferSchemaType<typeof paymentSchema>;
export type PaymentId = Types.ObjectId;

export const Payment = model("Payment", paymentSchema);
