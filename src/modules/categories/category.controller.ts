
import type { Request, Response } from "express";

import { AppError } from "../../common/AppError.js";
import { asyncHandler } from "../../common/asyncHandler.js";

import {
  createCategory,
  getCategories,
  getCategoryBySlug,
  updateCategory,
  deactivateCategory,
  reorderCategories,
} from "./category.service.js";

import { createCategorySchema, reorderCategoriesSchema } from "./category.validation.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";

export const createCategoryController = asyncHandler(
  async (req: Request, res: Response) => {
    const parsed = createCategorySchema.safeParse(req.body);

    if (!parsed.success) {
      throw new AppError(
        400,
        "Invalid category data",
        "VALIDATION_ERROR"
      );
    }

    const category = await createCategory(parsed.data);

    res.status(201).json({
      success: true,
      message: "Category created successfully",
      data: { category },
    });
  }
);

export const getCategoriesController = asyncHandler(
  async (req: Request, res: Response) => {
    const search =
      typeof req.query.search === "string"
        ? req.query.search
        : undefined;

    const categories = await getCategories(search);

    res.status(200).json({
      success: true,
      message: "Categories retrieved successfully",
      data: { categories },
    });
  }
);

export const getAdminCategoriesController = asyncHandler(
  async (req: Request, res: Response) => {
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const categories = await getCategories(search, true);
    res.status(200).json({
      success: true,
      message: "Categories retrieved successfully",
      data: { categories },
    });
  },
);

export const getCategoryBySlugController = asyncHandler(
  async (req: Request, res: Response) => {
    const slug = req.params.slug;

    if (typeof slug !== "string" || !slug.trim()) {
      throw new AppError(
        400,
        "A valid category slug is required",
        "INVALID_CATEGORY_SLUG"
      );
    }

    const category = await getCategoryBySlug(slug);

    res.status(200).json({
      success: true,
      message: "Category retrieved successfully",
      data: { category },
    });
  }
);


export const updateCategoryController = asyncHandler(
  async (req: Request, res: Response) => {
    const categoryId = req.params.id;

    if (typeof categoryId !== "string" || !categoryId.trim()) {
      throw new AppError(
        400,
        "A valid category ID is required",
        "INVALID_CATEGORY_ID"
      );
    }

    const parsed = createCategorySchema.safeParse(req.body);

    if (!parsed.success) {
      throw new AppError(
        400,
        "Invalid category data",
        "VALIDATION_ERROR"
      );
    }

    const category = await updateCategory(categoryId, parsed.data);

    res.status(200).json({
      success: true,
      message: "Category updated successfully",
      data: { category },
    });
  }
);

export const deactivateCategoryController = asyncHandler(
  async (req: Request, res: Response) => {
    const categoryId = req.params.id;

    if (typeof categoryId !== "string" || !categoryId.trim()) {
      throw new AppError(
        400,
        "A valid category ID is required",
        "INVALID_CATEGORY_ID"
      );
    }

    const category = await deactivateCategory(categoryId);

    res.status(200).json({
      success: true,
      message: "Category deactivated successfully",
      data: { category },
    });
  }
);

export const reorderCategoriesController = asyncHandler(
  async (req: Request, res: Response) => {
    const parsed = reorderCategoriesSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest(
        "Invalid category order",
        "VALIDATION_ERROR",
        parsed.error.flatten().fieldErrors
      );
    }

    await reorderCategories(parsed.data.categoryIds);
    await recordAuditEvent({
      actorUserId: req.auth?.userId,
      action: "category.reordered",
      entityType: "category",
      entityId: parsed.data.categoryIds.join(","),
      requestId: res.getHeader("x-request-id")?.toString(),
      ipAddress: req.ip,
    });

    res.status(200).json({ success: true, message: "Category order saved" });
  }
);
