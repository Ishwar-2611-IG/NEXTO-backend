import { Schema, model } from "mongoose";

const refreshSessionSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  familyId: { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  revokedAt: { type: Date, default: undefined },
  replacedByHash: { type: String, default: undefined },
  userAgent: { type: String, maxlength: 500, default: "" },
}, { timestamps: true, versionKey: false });

refreshSessionSchema.index({ userId: 1, familyId: 1, revokedAt: 1 });
export const RefreshSession = model("RefreshSession", refreshSessionSchema);
