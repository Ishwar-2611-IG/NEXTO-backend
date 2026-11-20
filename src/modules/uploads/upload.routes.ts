
import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { uploadProductImageController } from "./upload.controller.js";
import { uploadProductImage } from "./upload.middleware.js";

const router = Router();

router.post(
  "/product-image",
  authenticate,
  requirePermission("products.manage"),
  uploadProductImage,
  uploadProductImageController,
);

export default router;
