import { Schema, model } from "mongoose";

const addressSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    label: { type: String, trim: true, maxlength: 40, default: "Home" },
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    phone: { type: String, required: true, trim: true, match: /^\+?[0-9]{10,15}$/ },
    addressLine1: { type: String, required: true, trim: true, minlength: 5, maxlength: 200 },
    addressLine2: { type: String, trim: true, maxlength: 200, default: "" },
    city: { type: String, required: true, trim: true, maxlength: 100 },
    state: { type: String, required: true, trim: true, maxlength: 100 },
    postalCode: { type: String, required: true, trim: true, minlength: 4, maxlength: 12 },
    country: { type: String, required: true, trim: true, maxlength: 100 },
    isDefault: { type: Boolean, default: false, index: true },
  },
  { timestamps: true, versionKey: false },
);
addressSchema.index({ userId: 1, createdAt: -1 });
addressSchema.index(
  { userId: 1 },
  {
    unique: true,
    name: "one_default_address_per_user",
    partialFilterExpression: { isDefault: true },
  },
);
export const Address = model("Address", addressSchema);
