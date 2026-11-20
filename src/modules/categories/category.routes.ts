
import { Router } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { validate } from "../../middleware/validate.js";

import {
  createCategoryController,
  getCategoriesController,
  getAdminCategoriesController,
  getCategoryBySlugController,
  updateCategoryController,
  deactivateCategoryController,
  reorderCategoriesController,
} from "./category.controller.js";

import { createCategorySchema } from "./category.validation.js";

const router = Router();

// Public: list active categories.
router.get("/", getCategoriesController);
router.get("/admin", authenticate, requirePermission("categories.manage"), getAdminCategoriesController);

router.patch(
  "/reorder",
  authenticate,
  requirePermission("categories.manage"),
  reorderCategoriesController,
);

router.patch(
  "/:id",
  authenticate,
  requirePermission("categories.manage"),
  validate({ body: createCategorySchema }),
  updateCategoryController
);

router.delete(
  "/:id",
  authenticate,
  requirePermission("categories.manage"),
  deactivateCategoryController
);

// Staff with category permissions can create a category.
router.post(
  "/",
  authenticate,
  requirePermission("categories.manage"),
  validate({ body: createCategorySchema }),
  createCategoryController
);

// Public: retrieve an active category by slug.
router.get("/slug/:slug", getCategoryBySlugController);


export default router;
