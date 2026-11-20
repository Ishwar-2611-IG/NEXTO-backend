import { Schema, model } from "mongoose";
const auditLogSchema = new Schema({
  actorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
  action: { type: String, required: true, maxlength: 120, index: true },
  entityType: { type: String, required: true, maxlength: 80 },
  entityId: { type: String, required: true, maxlength: 120, index: true },
  requestId: { type: String, maxlength: 120, default: "" },
  ipAddress: { type: String, maxlength: 80, default: "" },
  metadata: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true, versionKey: false });
auditLogSchema.index({ createdAt: -1 });
export const AuditLog = model("AuditLog", auditLogSchema);
