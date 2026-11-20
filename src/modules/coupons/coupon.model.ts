import { Schema, model } from "mongoose";

const couponSchema = new Schema(
  {
    code: { type: String, required: true, trim: true, uppercase: true, unique: true, minlength: 3, maxlength: 40 },
    description: { type: String, trim: true, maxlength: 300, default: "" },
    discountType: { type: String, enum: ["percentage", "fixed"], required: true },
    discountValue: { type: Number, required: true, min: 1 },
    minSubtotal: { type: Number, min: 0, default: 0 }, // paise
    maxDiscount: { type: Number, min: 1 }, // paise, percentage coupons only
    startsAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    usageLimit: { type: Number, min: 1 },
    perUserLimit: { type: Number, min: 1, default: 1 },
    usageCount: { type: Number, min: 0, default: 0 },
    usedBy: [{ userId: { type: Schema.Types.ObjectId, ref: "User", required: true }, count: { type: Number, min: 1, default: 1 } }],
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, versionKey: false },
);
export const Coupon = model("Coupon", couponSchema);
