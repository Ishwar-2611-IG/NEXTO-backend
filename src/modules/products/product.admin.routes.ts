import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { validate } from "../../middleware/validate.js";
import {
  createProductController,
  getAdminProductsController,
  updateProductController,
  deleteProductController,
} from "./product.controller.js";
import { createProductSchema, updateProductSchema } from "./product.validation.js";

const router = Router();
router.use(authenticate, requirePermission("products.manage"));
router.get("/", getAdminProductsController);
router.post("/", validate({ body: createProductSchema }), createProductController);
router.patch("/:id", validate({ body: updateProductSchema }), updateProductController);
router.delete("/:id", deleteProductController);

export default router;
