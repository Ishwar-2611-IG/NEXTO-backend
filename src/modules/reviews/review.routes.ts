import { Router } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { validate } from "../../middleware/validate.js";
import { createReviewSchema, updateReviewSchema, moderateReviewSchema, reviewListQuerySchema } from "./review.validation.js";
import {
  createReviewController, deleteOwnReviewController, listAllReviewsController,
  listProductReviewsController, moderateReviewController, updateOwnReviewController,
} from "./review.controller.js";

const router = Router();
router.get("/product/:productId", asyncHandler(listProductReviewsController));
router.post("/", authenticate, validate({ body: createReviewSchema }), asyncHandler(createReviewController));
router.patch("/:reviewId", authenticate, validate({ body: updateReviewSchema }), asyncHandler(updateOwnReviewController));
router.delete("/:reviewId", authenticate, asyncHandler(deleteOwnReviewController));
router.get("/admin/all", authenticate, requirePermission("reviews.moderate"), validate({ query: reviewListQuerySchema }), asyncHandler(listAllReviewsController));
router.patch("/admin/:reviewId/moderation", authenticate, requirePermission("reviews.moderate"), validate({ body: moderateReviewSchema }), asyncHandler(moderateReviewController));
export default router;
