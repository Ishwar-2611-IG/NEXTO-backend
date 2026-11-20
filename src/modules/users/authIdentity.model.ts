import { Schema, model } from "mongoose";

const authIdentitySchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  provider: { type: String, enum: ["google", "apple"], required: true },
  providerUserId: { type: String, required: true, trim: true, maxlength: 255 },
  emailAtLogin: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
}, { timestamps: true, versionKey: false });

authIdentitySchema.index(
  { provider: 1, providerUserId: 1 },
  { unique: true, name: "uniq_auth_identity_provider_subject" },
);
authIdentitySchema.index({ userId: 1, provider: 1 });

export const AuthIdentity = model("AuthIdentity", authIdentitySchema);
