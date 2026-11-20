import { Schema, model, type HydratedDocument, type InferSchemaType } from "mongoose";
const refundSchema = new Schema({
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, index: true },
  paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true, index: true },
  requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  idempotencyKey: { type: String, required: true, trim: true, maxlength: 128 },
  providerRefundId: { type: String, trim: true, default: undefined },
  amount: { type: Number, required: true, min: 1 },
  currency: { type: String, required: true, default: "INR" },
  reason: { type: String, required: true, trim: true, maxlength: 500 },
  status: { type: String, enum: ["requested", "pending", "processed", "failed"], default: "requested", required: true },
  failureCode: { type: String, maxlength: 120, default: undefined },
  webhookEventIds: { type: [String], default: [] },
}, { timestamps: true, versionKey: false });
refundSchema.index({ orderId: 1, idempotencyKey: 1 }, { unique: true, name: "uniq_order_refund_idempotency" });
refundSchema.index({ providerRefundId: 1 }, { unique: true, partialFilterExpression: { providerRefundId: { $type: "string" } } });
export type RefundDocument = HydratedDocument<InferSchemaType<typeof refundSchema>>;
export const Refund = model("Refund", refundSchema);
