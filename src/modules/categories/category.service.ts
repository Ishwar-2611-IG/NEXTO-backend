
import { AppError } from "../../common/AppError.js";
import { Types } from "mongoose";
import { Product } from "../products/product.model.js";
import { Category } from "./category.model.js";
import type { CreateCategoryInput } from "./category.validation.js";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Create a category.
 */
export async function createCategory(input: CreateCategoryInput) {
  try {
    if (input.parentId) {
      const parent = await Category.findOne({
        _id: new Types.ObjectId(input.parentId),
        parentId: { $exists: false },
      }).select("_id").lean().exec();
      if (!parent) {
        throw AppError.badRequest("Parent category must be an existing root category", "INVALID_CATEGORY_PARENT");
      }
    }
    const { parentId, ...categoryFields } = input;
    return await Category.create({
      ...categoryFields,
      ...(parentId ? { parentId: new Types.ObjectId(parentId) } : {}),
    });
  } catch (error: unknown) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      throw new AppError(
        409,
        "A category with this slug already exists",
        "CATEGORY_ALREADY_EXISTS"
      );
    }

    throw error;
  }
}

/**
 * List active categories, with optional search.
 */
export async function getCategories(search?: string, includeInactive = false) {
  const filter: {
    isActive?: boolean;
    $or?: Array<{ name?: RegExp; description?: RegExp }>;
  } = includeInactive ? {} : { isActive: true };

  if (search?.trim()) {
    const pattern = new RegExp(escapeRegex(search.trim()), "i");

    filter.$or = [
      { name: pattern },
      { description: pattern },
    ];
  }

  const [categories, categoryIdCounts, legacyNameCounts] = await Promise.all([
    Category.find(filter).sort({ parentId: 1, sortOrder: 1, name: 1 }).lean().exec(),
    Product.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { categoryId: { $type: "objectId" } } },
      { $group: { _id: "$categoryId", count: { $sum: 1 } } },
    ]).exec(),
    Product.aggregate<{ _id: string; count: number }>([
      { $match: { $or: [{ categoryId: { $exists: false } }, { categoryId: null }] } },
      { $group: { _id: "$category", count: { $sum: 1 } } },
    ]).exec(),
  ]);
  const byId = new Map(categoryIdCounts.map((entry) => [String(entry._id), entry.count]));
  const byName = new Map(legacyNameCounts.map((entry) => [entry._id.toLowerCase(), entry.count]));
  return categories.map((category) => ({
    ...category,
    productCount:
      byId.get(String(category._id)) ??
      byName.get(category.name.toLowerCase()) ??
      0,
  }));
}

/**
 * Find one active category by its slug.
 */
export async function getCategoryBySlug(slug: string) {
  const category = await Category.findOne({
    slug: slug.trim().toLowerCase(),
    isActive: true,
  }).exec();

  if (!category) {
    throw new AppError(
      404,
      "Category not found",
      "CATEGORY_NOT_FOUND"
    );
  }

  return category;
}

/**
 * Update an existing category.
 * Accepts the complete category data for a PUT request.
 */
export async function updateCategory(
  categoryId: string,
  input: CreateCategoryInput
) {
  try {
    if (input.parentId) {
      if (input.parentId === categoryId) {
        throw AppError.badRequest("A category cannot be its own parent", "INVALID_CATEGORY_PARENT");
      }
      if (await Category.exists({ parentId: new Types.ObjectId(categoryId) })) {
        throw AppError.badRequest("A root category with children cannot be nested", "INVALID_CATEGORY_PARENT");
      }
      const parent = await Category.findOne({
        _id: new Types.ObjectId(input.parentId),
        parentId: { $exists: false },
      }).select("_id").lean().exec();
      if (!parent) {
        throw AppError.badRequest("Parent category must be an existing root category", "INVALID_CATEGORY_PARENT");
      }
    }
    const { parentId, ...categoryFields } = input;
    const category = await Category.findByIdAndUpdate(
      categoryId,
      {
        $set: {
          ...categoryFields,
          ...(parentId ? { parentId: new Types.ObjectId(parentId) } : {}),
        },
        ...(!parentId ? { $unset: { parentId: 1 } } : {}),
      },
      { new: true, runValidators: true },
    ).exec();

    if (!category) {
      throw new AppError(
        404,
        "Category not found",
        "CATEGORY_NOT_FOUND"
      );
    }

    return category;
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error;
    }

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      throw new AppError(
        409,
        "A category with this slug already exists",
        "CATEGORY_ALREADY_EXISTS"
      );
    }

    throw error;
  }
}

/**
 * Deactivate a category without permanently deleting its record.
 */
export async function deactivateCategory(categoryId: string) {
  const category = await Category.findByIdAndUpdate(
    categoryId,
    { $set: { isActive: false } },
    { new: true }
  ).exec();

  if (!category) {
    throw new AppError(
      404,
      "Category not found",
      "CATEGORY_NOT_FOUND"
    );
  }

  return category;
}

export async function reorderCategories(categoryIds: string[]) {
  const ids = categoryIds.map((id) => new Types.ObjectId(id));
  const categories = await Category.find({ _id: { $in: ids } })
    .select("_id parentId")
    .lean()
    .exec();
  if (categories.length !== ids.length) {
    throw AppError.badRequest("One or more categories do not exist", "INVALID_CATEGORY_ORDER");
  }
  const parentIds = new Set(categories.map((category) => String(category.parentId ?? "root")));
  if (parentIds.size !== 1) {
    throw AppError.badRequest("Categories can only be reordered among siblings", "INVALID_CATEGORY_ORDER");
  }
  await Category.bulkWrite(
    ids.map((id, sortOrder) => ({
      updateOne: {
        filter: { _id: id },
        update: { $set: { sortOrder } },
      },
    })),
  );
}
