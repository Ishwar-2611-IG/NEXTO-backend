import { Schema, model } from "mongoose";

const wishlistItemSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
  },
  { timestamps: true, versionKey: false },
);

wishlistItemSchema.index({ userId: 1, productId: 1 }, { unique: true });

export const WishlistItem = model("WishlistItem", wishlistItemSchema);
