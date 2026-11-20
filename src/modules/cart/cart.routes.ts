
import { Router } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import {
  addCartItemSchema,
  updateCartItemSchema,
} from "./cart.validation.js";
import {
  getCartController,
  addCartItemController,
  updateCartItemController,
  removeCartItemController,
  clearCartController,
} from "./cart.controller.js";

const router = Router();

router.use(authenticate);

router.get("/", asyncHandler(getCartController));

router.post(
  "/items",
  validate({ body: addCartItemSchema }),
  asyncHandler(addCartItemController)
);

router.patch(
  "/items/:itemId",
  validate({ body: updateCartItemSchema }),
  asyncHandler(updateCartItemController)
);

router.delete(
  "/items/:itemId",
  asyncHandler(removeCartItemController)
);

router.delete("/", asyncHandler(clearCartController));

export default router;
