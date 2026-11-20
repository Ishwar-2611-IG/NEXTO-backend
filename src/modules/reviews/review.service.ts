import { Types } from "mongoose";
import { AppError } from "../../common/AppError.js";
import { Product } from "../products/product.model.js";
import { Order } from "../orders/order.model.js";
import { Review } from "./review.model.js";
import type { CreateReviewInput, UpdateReviewInput } from "./review.validation.js";

function assertId(value: string, label: string) {
  if (!Types.ObjectId.isValid(value)) throw AppError.badRequest(`Invalid ${label}`);
}

async function refreshProductRating(productId: string) {
  const [summary] = await Review.aggregate([
    { $match: { productId: new Types.ObjectId(productId), isApproved: true } },
    { $group: { _id: "$productId", averageRating: { $avg: "$rating" }, reviewCount: { $sum: 1 } } },
  ]);
  // Product schema may not have rating fields yet. Persist only if those paths exist.
  const product = await Product.findById(productId).exec();
  if (!product) return;
  const target = product as unknown as { averageRating?: number; reviewCount?: number };
  if ("averageRating" in (product.toObject() as object)) target.averageRating = summary?.averageRating ?? 0;
  if ("reviewCount" in (product.toObject() as object)) target.reviewCount = summary?.reviewCount ?? 0;
  if (("averageRating" in (product.toObject() as object)) || ("reviewCount" in (product.toObject() as object))) {
    await product.save();
  }
}

export async function listProductReviews(productId: string, page = 1, limit = 10) {
  assertId(productId, "product ID");
  const filter = { productId: new Types.ObjectId(productId), isApproved: true };
  const [reviews, total] = await Promise.all([
    Review.find(filter).populate("userId", "name").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean().exec(),
    Review.countDocuments(filter).exec(),
  ]);
  return { reviews, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

export async function createReview(userId: string, input: CreateReviewInput) {
  assertId(userId, "user ID");
  const product = await Product.findOne({ _id: input.productId, isActive: true }).select("_id").lean().exec();
  if (!product) throw AppError.notFound("Active product not found");

  const order = await Order.findOne({
    _id: input.orderId,
    userId: new Types.ObjectId(userId),
    orderStatus: "delivered",
    "items.productId": new Types.ObjectId(input.productId),
  }).select("_id").lean().exec();
  if (!order) throw AppError.forbidden("A delivered order containing this product is required to review it");

  try {
    const review = await Review.create({
      productId: new Types.ObjectId(input.productId),
      userId: new Types.ObjectId(userId),
      orderId: new Types.ObjectId(input.orderId),
      rating: input.rating,
      title: input.title,
      comment: input.comment,
    });
    await refreshProductRating(input.productId);
    return review;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error &&
        (error as { code?: unknown }).code === 11000) {
      throw AppError.conflict("You have already reviewed this product", "REVIEW_EXISTS");
    }
    throw error;
  }
}

export async function updateOwnReview(userId: string, reviewId: string, input: UpdateReviewInput) {
  assertId(userId, "user ID"); assertId(reviewId, "review ID");
  const review = await Review.findOneAndUpdate(
    { _id: reviewId, userId: new Types.ObjectId(userId) },
    { $set: input },
    { new: true, runValidators: true },
  ).exec();
  if (!review) throw AppError.notFound("Review not found");
  await refreshProductRating(String(review.productId));
  return review;
}

export async function deleteOwnReview(userId: string, reviewId: string) {
  assertId(userId, "user ID"); assertId(reviewId, "review ID");
  const review = await Review.findOneAndDelete({ _id: reviewId, userId: new Types.ObjectId(userId) }).exec();
  if (!review) throw AppError.notFound("Review not found");
  await refreshProductRating(String(review.productId));
}

export async function moderateReview(
  reviewId: string,
  moderation: boolean | "approve" | "reject" | "flag",
) {
  assertId(reviewId, "review ID");
  const update =
    moderation === "flag"
      ? { isApproved: false, isFlagged: true }
      : moderation === "approve" || moderation === true
        ? { isApproved: true, isFlagged: false }
        : { isApproved: false, isFlagged: false };

  const review = await Review.findByIdAndUpdate(
    reviewId,
    { $set: update },
    { new: true, runValidators: true },
  )
    .populate("userId", "name email")
    .populate("productId", "name slug")
    .exec();
  if (!review) throw AppError.notFound("Review not found");
  const productIdStr =
    typeof review.productId === "object" && review.productId !== null && "_id" in review.productId
      ? String((review.productId as { _id: unknown })._id)
      : String(review.productId);
  await refreshProductRating(productIdStr);
  return review;
}

export async function listAllReviews(page = 1, limit = 20, isApproved?: boolean) {
  const filter: { isApproved?: boolean } =
    isApproved !== undefined ? { isApproved } : {};
  const [reviews, total] = await Promise.all([
    Review.find(filter).populate("userId", "name email").populate("productId", "name slug").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean().exec(),
    Review.countDocuments(filter).exec(),
  ]);
  return { reviews, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}
