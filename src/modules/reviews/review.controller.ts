import type { Request, Response } from "express";
import { AppError } from "../../common/AppError.js";
import * as service from "./review.service.js";

function getUserId(req: Request) {
  const id = req.auth?.userId;
  if (!id) throw AppError.unauthorized();
  return id;
}
function pageNumber(value: unknown, fallback: number) {
  const n = Number(value ?? fallback);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 50) : fallback;
}

export async function listProductReviewsController(req: Request, res: Response) {
  const result = await service.listProductReviews(req.params.productId as string, pageNumber(req.query.page, 1), pageNumber(req.query.limit, 10));
  res.status(200).json({ success: true, data: result });
}
export async function createReviewController(req: Request, res: Response) {
  const review = await service.createReview(getUserId(req), req.body);
  res.status(201).json({ success: true, message: "Review submitted", data: { review } });
}
export async function updateOwnReviewController(req: Request, res: Response) {
  const review = await service.updateOwnReview(getUserId(req), req.params.reviewId as string, req.body);
  res.status(200).json({ success: true, data: { review } });
}
export async function deleteOwnReviewController(req: Request, res: Response) {
  await service.deleteOwnReview(getUserId(req), req.params.reviewId as string);
  res.status(200).json({ success: true, message: "Review deleted" });
}
export async function listAllReviewsController(req: Request, res: Response) {
  const isApprovedParam = req.query.isApproved;
  const isApproved =
    isApprovedParam === "true"
      ? true
      : isApprovedParam === "false"
        ? false
        : undefined;
  const result = await service.listAllReviews(
    pageNumber(req.query.page, 1),
    pageNumber(req.query.limit, 20),
    isApproved,
  );
  res.status(200).json({ success: true, data: result });
}
export async function moderateReviewController(req: Request, res: Response) {
  const body = req.body as { isApproved?: boolean; action?: "approve" | "reject" | "flag" };
  const moderation = body.action ?? Boolean(body.isApproved);
  const review = await service.moderateReview(req.params.reviewId as string, moderation);
  res.status(200).json({ success: true, message: "Review moderation updated", data: { review } });
}
