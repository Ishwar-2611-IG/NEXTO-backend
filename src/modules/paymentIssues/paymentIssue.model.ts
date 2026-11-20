import { Schema, model } from "mongoose";

/** Durable queue for money discrepancies; never silently discard these cases. */
const paymentIssueSchema = new Schema({
  type: { type: String, enum: ["late_capture", "duplicate_capture", "payment_refund_mismatch", "missing_payment_record", "provider_sync_mismatch", "authorized_after_cancel"], required: true, index: true },
  status: { type: String, enum: ["open", "investigating", "resolved", "auto_refund_requested"], default: "open", required: true, index: true },
  orderId: { type: Schema.Types.ObjectId, ref: "Order", default: undefined, index: true },
  paymentId: { type: Schema.Types.ObjectId, ref: "Payment", default: undefined, index: true },
  providerEventId: { type: String, trim: true, maxlength: 200, default: undefined },
  dedupeKey: { type: String, trim: true, maxlength: 300, default: undefined },
  providerOrderId: { type: String, trim: true, maxlength: 120, default: "" },
  providerPaymentId: { type: String, trim: true, maxlength: 120, default: "" },
  amount: { type: Number, min: 0, default: 0 },
  currency: { type: String, trim: true, uppercase: true, default: "INR" },
  description: { type: String, required: true, maxlength: 500 },
  resolution: { type: String, maxlength: 1000, default: "" },
  resolvedBy: { type: Schema.Types.ObjectId, ref: "User", default: undefined },
  resolvedAt: { type: Date, default: undefined },
  alertAcknowledgedAt: { type: Date, default: undefined },
}, { timestamps: true, versionKey: false });
paymentIssueSchema.index({ status: 1, createdAt: -1 });
paymentIssueSchema.index({ providerEventId: 1 }, { unique: true, sparse: true });
paymentIssueSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true, name: "uniq_payment_issue_dedupe_key" });
export const PaymentIssue = model("PaymentIssue", paymentIssueSchema);
