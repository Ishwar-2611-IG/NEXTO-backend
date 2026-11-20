import { Schema, model } from "mongoose";
const inventoryLedgerSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
  sku: { type: String, required: true, uppercase: true, trim: true, index: true },
  delta: { type: Number, required: true, validate: Number.isSafeInteger },
  before: { type: Number, required: true, min: 0 },
  after: { type: Number, required: true, min: 0 },
  reason: { type: String, required: true, maxlength: 300 },
  orderId: { type: Schema.Types.ObjectId, ref: "Order", default: undefined },
  actorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true, versionKey: false });
inventoryLedgerSchema.index({ createdAt: -1 });
export const InventoryLedger = model("InventoryLedger", inventoryLedgerSchema);
