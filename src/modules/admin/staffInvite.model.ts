import { Schema, model, type Types } from "mongoose";

export interface IStaffInvite {
  email: string;
  role: "support" | "inventory_manager";
  tokenHash: string;
  createdBy: Types.ObjectId;
  expiresAt: Date;
  acceptedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const staffInviteSchema = new Schema<IStaffInvite>({
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254, index: true },
  role: { type: String, enum: ["support", "inventory_manager"], required: true },
  tokenHash: { type: String, required: true, unique: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  acceptedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });
staffInviteSchema.index({ email: 1, acceptedAt: 1 });
export const StaffInvite = model<IStaffInvite>("StaffInvite", staffInviteSchema);
