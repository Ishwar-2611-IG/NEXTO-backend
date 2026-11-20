import { Schema, model } from "mongoose";

const storeContentSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "storefront" },
    banners: { type: [Schema.Types.Mixed], default: [] },
    announcement: {
      type: Schema.Types.Mixed,
      default: {
        text: "Complimentary express shipping on orders above ₹2,999",
        isActive: false,
        bgColor: "#1F3A2E",
        textColor: "#FFFFFF",
      },
    },
    collections: { type: [Schema.Types.Mixed], default: [] },
    policies: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, versionKey: false },
);

export const StoreContent = model("StoreContent", storeContentSchema);
