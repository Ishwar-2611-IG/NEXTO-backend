import { Types } from "mongoose";
import { AppError } from "../../common/AppError.js";
import { Product } from "../products/product.model.js";
import { storefrontAvailability } from "../products/product.service.js";
import { WishlistItem } from "./wishlist.model.js";

function assertId(value: string, label: string) {
  if (!Types.ObjectId.isValid(value)) throw AppError.badRequest(`Invalid ${label}`);
}

export async function listWishlist(userId: string) {
  assertId(userId, "user ID");
  return WishlistItem.find({ userId: new Types.ObjectId(userId) })
    .sort({ createdAt: -1 })
    .populate("productId")
    .lean()
    .exec();
}

export async function addToWishlist(userId: string, productId: string) {
  assertId(userId, "user ID");
  assertId(productId, "product ID");

  const product = await Product.findOne({
    _id: productId,
    ...storefrontAvailability(),
  }).select("_id").lean().exec();

  if (!product) throw AppError.notFound("Active product not found");

  try {
    const item = await WishlistItem.create({
      userId: new Types.ObjectId(userId),
      productId: new Types.ObjectId(productId),
    });
    return item;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error &&
        (error as { code?: unknown }).code === 11000) {
      throw AppError.conflict("Product is already in your wishlist", "WISHLIST_DUPLICATE");
    }
    throw error;
  }
}

export async function removeFromWishlist(userId: string, productId: string) {
  assertId(userId, "user ID");
  assertId(productId, "product ID");
  const result = await WishlistItem.deleteOne({
    userId: new Types.ObjectId(userId),
    productId: new Types.ObjectId(productId),
  }).exec();
  if (result.deletedCount === 0) throw AppError.notFound("Wishlist item not found");
}

export async function clearWishlist(userId: string) {
  assertId(userId, "user ID");
  const result = await WishlistItem.deleteMany({ userId: new Types.ObjectId(userId) }).exec();
  return { deletedCount: result.deletedCount };
}
