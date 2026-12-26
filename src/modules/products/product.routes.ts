
import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import {
  removeProductImageController,
} from "./product-image.controller.js";

import {
  createProductController,
  getProductBySlugController,
  getProductsController,
  updateProductController,
  deleteProductController,
} from "./product.controller.js";

import {
  createProductSchema,
  updateProductSchema,
} from "./product.validation.js";
import { uploadImage } from "../../middleware/uploadImage.js";
import { requirePermission } from "../../middleware/permissions.js";
import { authenticate } from "../../middleware/authenticate.js";
import {
  uploadProductImageController,
} from "./product-image.controller.js";


import { productSearchRateLimiter } from "../../middleware/rateLimiter.js";

const router = Router();

// Public: customers can browse active products.
router.get("/", (req, res, next) => {
  if (req.query.search === undefined) return next();
  return productSearchRateLimiter(req, res, next);
}, getProductsController);

// Public: retrieve a product by its slug.
router.get("/slug/:slug", getProductBySlugController);
// Compatibility route used by the storefront's product detail pages.
router.get("/:slug", getProductBySlugController);


// Protected: only staff with product permissions can create products.
router.post(
  "/",
  authenticate,
  requirePermission("products.manage"),
  validate({ body: createProductSchema }),
  createProductController
);

router.patch(
  "/:id",
  authenticate,
  requirePermission("products.manage"),
  validate({ body: updateProductSchema }),
  updateProductController,
);

router.delete(
  "/:id",
  authenticate,
  requirePermission("products.manage"),
  deleteProductController,
);

router.post(
  "/admin/images",
  authenticate,
  requirePermission("products.manage"),
  uploadImage.single("image"),
  uploadProductImageController,
);

router.post(
  "/admin/:productId/images/remove",
  authenticate,
  requirePermission("products.manage"),
  removeProductImageController,
);
export default router;
