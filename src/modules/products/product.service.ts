
import { Types } from "mongoose";
import { AppError } from "../../common/AppError.js";
import { Category } from "../categories/category.model.js";
import { Product, type ProductInputData } from "./product.model.js";
import type {
  AdminProductListQuery,
  CreateProductInput,
  UpdateProductInput,
} from "./product.validation.js";
interface ProductListOptions {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  // Clothing-specific deep filters
  size?: string;
  color?: string;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: "newest" | "price_asc" | "price_desc" | "name_asc";
  newArrival?: boolean;
}

type ProductFilter = {
  isActive: boolean;
  category?: string;
  categoryId?: Types.ObjectId;
  $and?: Record<string, unknown>[];
  newArrival?: boolean;
  price?: { $gte?: number; $lte?: number };
  variants?: { $elemMatch: Record<string, unknown> };
};

type ProductImageInput = CreateProductInput["images"][number];

// Normalize images while preserving Cloudinary identifiers when supplied.
function normalizeImages(images: ProductImageInput[]) {
  return images.map((image) => ({
    url: image.url,
    alt: image.alt ?? "",
    ...(image.publicId ? { publicId: image.publicId } : {}),
  }));
}

// Verify the category exists and is active before linking a product.
async function resolveProductCategory(input: CreateProductInput) {
  if (!input.categoryId) {
    return {
      category: input.category,
      categoryId: undefined,
    };
  }

  const category = await Category.findOne({
    _id: input.categoryId,
    isActive: true,
  }).exec();

  if (!category) {
    throw new AppError(
      400,
      "Selected category does not exist or is inactive",
      "INVALID_CATEGORY",
    );
  }

  return {
    category: category.name,
    categoryId: new Types.ObjectId(input.categoryId),
  };
}

function isDuplicateSlug(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    "code" in error && error.code === 11000 &&
    "keyPattern" in error && typeof error.keyPattern === "object" &&
    error.keyPattern !== null && ("slug" in error.keyPattern || "slugHistory" in error.keyPattern);
}

// Convert MongoDB duplicate-key errors into a consistent API error.
function handleDuplicateProductError(error: unknown): never {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  ) {
    throw new AppError(
      409,
      "A product with this slug or a unique field already exists",
      "PRODUCT_ALREADY_EXISTS",
    );
  }

  throw error;
}

/**
 * Create a new product.
 */
export async function createProduct(input: CreateProductInput) {
  try {
    const categoryData = await resolveProductCategory(input);

    const productData: ProductInputData = {
      name: input.name,
      slug: input.slug,
      description: input.description,
      metaTitle: input.metaTitle ?? "",
      metaDescription: input.metaDescription ?? "",
      ogImage: input.ogImage ?? "",
      tags: input.tags ?? [],
      material: input.material ?? "",
      fitType: input.fitType ?? "Regular",
      careInstructions: input.careInstructions ?? [],
      price: input.price,
      ...(input.salePricePaise !== undefined ? { salePricePaise: input.salePricePaise } : {}),
      ...(input.saleStartsAt !== undefined ? { saleStartsAt: input.saleStartsAt } : {}),
      ...(input.saleEndsAt !== undefined ? { saleEndsAt: input.saleEndsAt } : {}),
      category: categoryData.category,
      audience: input.audience ?? "unisex",
      images: normalizeImages(input.images),
      variants: input.variants,
      ...(categoryData.categoryId
        ? { categoryId: categoryData.categoryId }
        : {}),
      isActive: input.status ? input.status === "active" : input.isActive ?? true,
      status: input.status ?? (input.isActive === false ? "draft" : "active"),
      featured: input.featured ?? false,
      newArrival: input.newArrival ?? false,
      ...(input.availableFrom !== undefined ? { availableFrom: input.availableFrom } : {}),
      ...(input.compareAtPrice !== undefined
        ? { compareAtPrice: input.compareAtPrice }
        : {}),
    };

    for (let attempt = 0; attempt < 10; attempt++) {
      const suffix = attempt === 0 ? "" : "-" + attempt;
      const slug = productData.slug.slice(0, 180 - suffix.length).replace(/-+$/, "") + suffix;
      try {
        return await Product.create({ ...productData, slug, slugHistory: [slug] });
      } catch (error) {
        if (!isDuplicateSlug(error)) throw error;
      }
    }
    throw AppError.conflict("Could not allocate a unique slug", "PRODUCT_ALREADY_EXISTS");
  } catch (error: unknown) {
    handleDuplicateProductError(error);
  }
}

/** Match products eligible for public display and purchase, including older records without a date. */
export function storefrontAvailability(now = new Date()) {
  return {
    isActive: true,
    $or: [
      { availableFrom: null },
      { availableFrom: { $lte: now } },
    ],
  };
}

/**
 * Get active products with pagination and optional filters.
 */
export async function getProducts(options: ProductListOptions = {}) {
  const page = options.page ?? 1;
  const limit = options.limit ?? 12;

  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new AppError(
      400,
      "Page must be positive and limit must be between 1 and 100",
      "INVALID_PAGINATION",
    );
  }

  const { isActive, $or } = storefrontAvailability();
  const filter: ProductFilter = { isActive, $and: [{ $or }] };

  // Category filter (string slug fallback when no categoryId is given).
  if (options.category?.trim()) {
    filter.category = options.category.trim();
  }
  if (options.newArrival !== undefined) filter.newArrival = options.newArrival;

  const search = options.search?.trim();
  if (search) {
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(escapedSearch, "i");
    filter.$and = [
      ...(filter.$and ?? []),
      { $or: [
        { name: pattern },
        { category: pattern },
        { tags: pattern },
        { "variants.sku": pattern },
        { description: pattern },
      ] },
    ];
  }

  // ─── Price range filter ───────────────────────────────────────────────────
  if (options.minPrice !== undefined || options.maxPrice !== undefined) {
    filter.price = {};
    if (options.minPrice !== undefined) filter.price.$gte = options.minPrice;
    if (options.maxPrice !== undefined) filter.price.$lte = options.maxPrice;
  }

  // ─── Variant-level clothing filters (size + color) ────────────────────────
  // $elemMatch ensures BOTH size AND color must be present on the SAME variant.
  // Without $elemMatch, {size:M} + {color:red} could match different variants.
  if (options.size?.trim() || options.color?.trim()) {
    const variantMatch: Record<string, unknown> = { stock: { $gt: 0 } };
    if (options.size?.trim())  variantMatch.size  = options.size.trim().toUpperCase();
    if (options.color?.trim()) variantMatch.color = options.color.trim().toLowerCase();
    filter.variants = { $elemMatch: variantMatch };
  }

  // ─── Sorting ──────────────────────────────────────────────────────────────
  const sortMap: Record<string, Record<string, 1 | -1>> = {
    newest:     { createdAt: -1, _id: -1 },
    price_asc:  { price: 1, _id: 1 },
    price_desc: { price: -1, _id: -1 },
    name_asc:   { name: 1, _id: 1 },
  };
  const sortStage = sortMap[options.sortBy ?? "newest"];

  const skip = (page - 1) * limit;

  const [products, total] = await Promise.all([
    Product.find(filter)
      .sort(sortStage)
      .skip(skip)
      .limit(limit)
      .exec(),
    Product.countDocuments(filter).exec(),
  ]);

  return {
    products,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
    },
  };
}

export async function getAdminProducts(options: AdminProductListQuery) {
  const filter: Record<string, unknown> = {};
  if (options.status !== "all") filter.isActive = options.status === "active";
  if (options.category) filter.category = options.category;
  if (options.audience) filter.audience = options.audience;
  if (options.search) {
    const escapedSearch = options.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const searchRegex = new RegExp(escapedSearch, "i");
    filter.$or = [
      { name: searchRegex },
      { category: searchRegex },
      { slug: searchRegex },
      { "variants.sku": searchRegex },
    ];
  }

  const skip = (options.page - 1) * options.limit;
  const [products, total] = await Promise.all([
    Product.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(options.limit).exec(),
    Product.countDocuments(filter).exec(),
  ]);
  return {
    products,
    pagination: {
      page: options.page,
      limit: options.limit,
      total,
      totalPages: Math.ceil(total / options.limit),
      hasNextPage: options.page * options.limit < total,
      hasPreviousPage: options.page > 1,
    },
  };
}

/**
 * Get one active product by its URL-friendly slug.
 */
export async function getProductBySlug(slug: string) {
  const normalizedSlug = slug.trim().toLowerCase();

  if (!normalizedSlug) {
    throw new AppError(
      400,
      "Product slug is required",
      "INVALID_PRODUCT_SLUG",
    );
  }

  const product = await Product.findOne({
    ...storefrontAvailability(),
    $and: [{ $or: [{ slug: normalizedSlug }, { slugHistory: normalizedSlug }] }],
  }).exec();

  if (!product) {
    throw new AppError(
      404,
      "Product not found",
      "PRODUCT_NOT_FOUND",
    );
  }

  return product;
}

/**
 * Update an existing product.
 * This function currently accepts the complete create-product schema.
 */

export async function updateProduct(
  productId: string,
  input: UpdateProductInput,
) {
  if (!Types.ObjectId.isValid(productId)) {
    throw new AppError(
      400,
      "Invalid product ID",
      "INVALID_PRODUCT_ID",
    );
  }

  try {
    const existingProduct = await Product.findById(productId).exec();

    if (!existingProduct) {
      throw new AppError(
        404,
        "Product not found",
        "PRODUCT_NOT_FOUND",
      );
    }

    // Stock is deliberately excluded from product-content edits. Inventory must
    // change through the audited /admin/inventory/adjust endpoint only.
    const setData: Record<string, unknown> = {};
    let unsetCategoryId = false;

    for (const field of [
      "name",
      "slug",
      "description",
      "metaTitle",
      "metaDescription",
      "ogImage",
      "tags",
      "material",
      "fitType",
      "careInstructions",
      "price",
      "salePricePaise",
      "saleStartsAt",
      "saleEndsAt",
      "compareAtPrice",
      "category",
      "audience",
      "images",
      "featured",
      "newArrival",
      "availableFrom",
    ] as const) {
      const value = input[field];

      if (value !== undefined) {
        setData[field] = value;
      }

      if (input.status !== undefined) {
        setData.status = input.status;
        setData.isActive = input.status === "active";
      } else if (input.isActive !== undefined) {
        setData.isActive = input.isActive;
        setData.status = input.isActive ? "active" : "draft";
      }
    }

    // Check the final price combination, including unchanged values.
    const nextPrice = input.price ?? existingProduct.price;
    const nextCompareAtPrice =
      input.compareAtPrice !== undefined
        ? input.compareAtPrice
        : existingProduct.compareAtPrice;

if (
  nextCompareAtPrice != null &&
  nextCompareAtPrice < nextPrice
) {
  throw new AppError(
    400,
    "Compare-at price must be greater than or equal to price",
    "INVALID_PRICE_COMPARISON",
  );
}

    // Resolve a selected category and keep its name synchronized.
    if (input.categoryId !== undefined) {
      const category = await Category.findOne({
        _id: input.categoryId,
        isActive: true,
      }).exec();

      if (!category) {
        throw new AppError(
          400,
          "Selected category does not exist or is inactive",
          "INVALID_CATEGORY",
        );
      }

      setData.category = category.name;
      setData.categoryId = category._id;
    } else if (input.category !== undefined) {
      setData.category = input.category;
      unsetCategoryId = true;
    }

    // Normalize image objects before saving.
    if (input.images !== undefined) {
      setData.images = input.images.map((image) => ({
        url: image.url,
        alt: image.alt ?? "",
        ...(image.publicId !== undefined
          ? { publicId: image.publicId }
          : {}),
      }));
    }

    let variantsForAtomicUpdate: Array<Record<string, unknown>> | undefined;
    if (input.variants !== undefined) {
      // Stock is preserved by an update pipeline against the latest document,
      // not the potentially stale document read above.
      variantsForAtomicUpdate = input.variants.map((variant) => ({
        ...variant,
        images: (variant.images ?? []).map((image) => ({ url: image.url, alt: image.alt ?? "", ...(image.publicId ? { publicId: image.publicId } : {}) })),
      })) as Array<Record<string, unknown>>;
    }

    if (Object.keys(setData).length === 0 && !variantsForAtomicUpdate) {
      throw new AppError(
        400,
        "Provide at least one field to update",
        "EMPTY_PRODUCT_UPDATE",
      );
    }

    const slugChanged = input.slug !== undefined && input.slug !== existingProduct.slug;
    if (!slugChanged) delete setData.slug;
    const slugHistory = slugChanged ? [existingProduct.slug, input.slug] : undefined;
    const updateFilter = { _id: productId, ...(slugChanged ? { slug: existingProduct.slug } : {}) };
    let updatedProduct;
    if (variantsForAtomicUpdate) {
      // Pipeline evaluates existing stock atomically at write time. Product
      // content edits can no longer overwrite inventory decremented by checkout.
      const stages: Array<Record<string, unknown>> = [];
      if (Object.keys(setData).length > 0) stages.push({ $set: Object.fromEntries(Object.entries(setData).map(([key, value]) => [key, { $literal: value }])) });
      stages.push({ $set: { variants: { $map: {
        input: { $literal: variantsForAtomicUpdate }, as: "incoming",
        in: { $let: {
          vars: { existing: { $arrayElemAt: [ { $filter: { input: "$variants", as: "current", cond: { $eq: ["$$current.sku", "$$incoming.sku"] } } }, 0 ] } },
          in: { $mergeObjects: ["$$incoming", { stock: { $ifNull: ["$$existing.stock", 0] } }] },
        } },
      } } } });
      if (slugHistory) stages.push({ $set: { slugHistory: { $setUnion: [{ $ifNull: ["$slugHistory", []] }, { $literal: slugHistory }] } } });
      if (unsetCategoryId) stages.push({ $unset: "categoryId" });
      updatedProduct = await Product.findOneAndUpdate(updateFilter, stages, { new: true, updatePipeline: true }).exec();
    } else {
      const updateQuery: Record<string, unknown> = { $set: setData };
      if (unsetCategoryId) updateQuery.$unset = { categoryId: 1 };
      if (slugHistory) updateQuery.$addToSet = { slugHistory: { $each: slugHistory } };
      updatedProduct = await Product.findOneAndUpdate(updateFilter, updateQuery, { new: true, runValidators: true }).exec();
    }

    if (!updatedProduct && slugChanged && await Product.exists({ _id: productId })) {
      throw AppError.conflict("The product slug changed. Reload and try again.", "PRODUCT_SLUG_CHANGED");
    }

    if (!updatedProduct) {
      throw new AppError(
        404,
        "Product not found",
        "PRODUCT_NOT_FOUND",
      );
    }

    return updatedProduct;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    // Keep your existing duplicate-slug/SKU error handler.
    handleDuplicateProductError(error);
  }
}

/**
 * Soft-delete a product by marking it inactive.
 * This preserves historical order references.
 */
export async function deleteProduct(productId: string) {
  if (!Types.ObjectId.isValid(productId)) {
    throw new AppError(
      400,
      "Invalid product ID",
      "INVALID_PRODUCT_ID",
    );
  }

  const product = await Product.findByIdAndUpdate(
    productId,
    { $set: { isActive: false } },
    { new: true, runValidators: true },
  ).exec();

  if (!product) {
    throw new AppError(
      404,
      "Product not found",
      "PRODUCT_NOT_FOUND",
    );
  }

  return product;
}


/** Returns the scheduled sale price only while its configured window is active. */
export function getEffectivePrice(product: { price: number; salePricePaise?: number | null; saleStartsAt?: Date | null; saleEndsAt?: Date | null }, now = new Date()): number {
  if (product.salePricePaise == null) return product.price;
  if (product.saleStartsAt && product.saleStartsAt.getTime() > now.getTime()) return product.price;
  if (product.saleEndsAt && product.saleEndsAt.getTime() < now.getTime()) return product.price;
  return product.salePricePaise < product.price ? product.salePricePaise : product.price;
}
