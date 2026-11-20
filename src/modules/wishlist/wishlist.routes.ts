import { Router } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import { wishlistProductSchema } from "./wishlist.validation.js";
import {
  addToWishlistController,
  clearWishlistController,
  listWishlistController,
  removeFromWishlistController,
} from "./wishlist.controller.js";

const router = Router();
router.use(authenticate);
router.get("/", asyncHandler(listWishlistController));
router.post("/", validate({ body: wishlistProductSchema }), asyncHandler(addToWishlistController));
router.delete("/", asyncHandler(clearWishlistController));
router.delete("/:productId", asyncHandler(removeFromWishlistController));
export default router;
