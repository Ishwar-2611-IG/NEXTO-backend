
import { z } from "zod";

// Reusable validation for a product image.
const productImageSchema = z
  .object({
    url: z
      .string()
      .trim()
      .max(2000, "Image URL is too long")
      .pipe(z.url("Please provide a valid image URL")),

    alt: z.string().trim().max(200).optional().default(""),

    publicId: z
      .string()
      .trim()
      .regex(
        /^nexto\/products\/[A-Za-z0-9_-]+$/,
        "Invalid Cloudinary product image ID",
      ),
  })
  .strict()
  .refine((image) => {
    try {
      const url = new URL(image.url);
      return url.protocol === "https:" &&
        url.hostname === "res.cloudinary.com" &&
        decodeURIComponent(url.pathname).includes(image.publicId);
    } catch {
      return false;
    }
  }, {
    message: "Product image must be hosted in Cloudinary and match its public ID",
    path: ["url"],
  });

// Validation for each size/color combination.
const productVariantSchema = z
  .object({
    sku: z
      .string()
      .trim()
      .min(1, "SKU is required")
      .max(80)
      .regex(
        /^[A-Za-z0-9_-]+$/,
        "SKU contains invalid characters",
      ),

    size: z
      .string()
      .trim()
      .min(1, "Size is required")
      .max(30),

    color: z
      .string()
      .trim()
      .min(1, "Color is required")
      .max(50),

    stock: z.number().int().min(0, "Stock cannot be negative"),
    // Optional overrides let each size/color SKU carry its own price and media.
    pricePaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    compareAtPricePaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    barcode: z.string().trim().max(80).regex(/^[A-Za-z0-9_-]*$/).optional(),
    weightGrams: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    images: z.array(productImageSchema).max(10).optional().default([]),
  })
  .strict();


  // Shared product fields, before cross-field refinements.
const productObjectSchema = z
  .object({
    name: z.string().trim().min(2).max(160),

    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(2)
      .max(180)
      .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Slug must contain lowercase letters, numbers, and single hyphens between segments",
      ),

    description: z.string().trim().min(1).max(5000),
    metaTitle: z.string().trim().max(60).optional(),
    metaDescription: z.string().trim().max(160).optional(),
    ogImage: z.string().trim().max(2000).pipe(z.url()).optional().or(z.literal("")),
    tags: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
    material: z.string().trim().max(200).optional(),
    fitType: z.enum(["Slim", "Regular", "Relaxed", "Oversized"]).optional(),
    careInstructions: z.array(z.object({
      icon: z.enum(["wash", "iron", "dry", "bleach", "warning"]),
      text: z.string().trim().min(1).max(200),
    }).strict()).max(20).optional(),

    // Prices are stored in paise: 79900 = ₹799.
    price: z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER),

    salePricePaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    saleStartsAt: z.coerce.date().optional(),
    saleEndsAt: z.coerce.date().optional(),
    compareAtPrice: z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER)
      .optional(),

    category: z.string().trim().min(1).max(80),
    audience: z.enum(["men", "women", "unisex", "accessories"]).optional(),

    categoryId: z
      .string()
      .regex(
        /^[a-f\d]{24}$/i,
        "Category ID must be a valid MongoDB ObjectId",
      )
      .optional(),

    images: z.array(productImageSchema).max(10).optional(),

    variants: z.array(productVariantSchema).min(1).max(100),

    isActive: z.boolean().optional(),
    status: z.enum(["draft", "active"]).optional(),
    featured: z.boolean().optional(),
    newArrival: z.boolean().optional(),
    availableFrom: z.coerce.date().optional(),
  })
  .strict();


// Main product creation validation.
// Creation requires all mandatory product fields.
export const createProductSchema = productObjectSchema
  // Zod v4 fills defaults even when a schema becomes partial. Apply defaults only
  // during creation so a PATCH never overwrites omitted fields.
  .extend({
    metaTitle: productObjectSchema.shape.metaTitle.default(""),
    metaDescription: productObjectSchema.shape.metaDescription.default(""),
    tags: productObjectSchema.shape.tags.default([]),
    material: productObjectSchema.shape.material.default(""),
    fitType: productObjectSchema.shape.fitType.default("Regular"),
    careInstructions: productObjectSchema.shape.careInstructions.default([]),
    audience: productObjectSchema.shape.audience.default("unisex"),
    images: productObjectSchema.shape.images.default([]),
    featured: productObjectSchema.shape.featured.default(false),
    newArrival: productObjectSchema.shape.newArrival.default(false),
  })
  .refine(
    (product) =>
      product.compareAtPrice === undefined ||
      product.compareAtPrice >= product.price,
    {
      message: "Compare-at price must be greater than or equal to price",
      path: ["compareAtPrice"],
    },
  )
  .refine((product) => product.salePricePaise === undefined || product.price === undefined || product.salePricePaise < product.price, { message: "Sale price must be lower than the base price", path: ["salePricePaise"] })
  .refine((product) => product.saleStartsAt === undefined || product.saleEndsAt === undefined || product.saleEndsAt > product.saleStartsAt, { message: "Sale end must be after sale start", path: ["saleEndsAt"] })
  .refine(
    (product) => product.status === undefined || product.isActive === undefined || product.status === (product.isActive ? "active" : "draft"),
    { message: "Status must agree with the active toggle", path: ["status"] },
  )
  .refine(
    (product) => product.salePricePaise === undefined || product.salePricePaise < product.price,
    { message: "Sale price must be lower than the base price", path: ["salePricePaise"] },
  )
  .refine(
    (product) => product.saleStartsAt === undefined || product.saleEndsAt === undefined || product.saleEndsAt > product.saleStartsAt,
    { message: "Sale end must be after sale start", path: ["saleEndsAt"] },
  )
  .refine(
    (product) => new Set(product.variants.map((variant) => variant.sku.toUpperCase())).size === product.variants.length,
    { message: "Each variant must have a unique SKU within this product", path: ["variants"] },
  )
  .refine(
    (product) => product.variants.every((variant) =>
      variant.compareAtPricePaise === undefined ||
      variant.compareAtPricePaise >= (variant.pricePaise ?? product.price),
    ),
    { message: "Variant compare-at price must be greater than or equal to its price", path: ["variants"] },
  );

// Updates accept only the fields the client wants to change.
export const updateProductSchema = productObjectSchema
  .partial()
  .strict()
  .refine(
    (product) => product.status === undefined || product.isActive === undefined || product.status === (product.isActive ? "active" : "draft"),
    { message: "Status must agree with the active toggle", path: ["status"] },
  )
  .refine(
    (product) =>
      product.compareAtPrice === undefined ||
      product.price === undefined ||
      product.compareAtPrice >= product.price,
    {
      message: "Compare-at price must be greater than or equal to price",
      path: ["compareAtPrice"],
    },
  )
  .refine((product) => product.salePricePaise === undefined || product.price === undefined || product.salePricePaise < product.price, { message: "Sale price must be lower than the base price", path: ["salePricePaise"] })
  .refine((product) => product.saleStartsAt === undefined || product.saleEndsAt === undefined || product.saleEndsAt > product.saleStartsAt, { message: "Sale end must be after sale start", path: ["saleEndsAt"] })
  .refine(
    (product) =>
      product.variants === undefined ||
      new Set(
        product.variants.map((variant) =>
          variant.sku.toUpperCase(),
        ),
      ).size === product.variants.length,
    {
      message: "Each variant must have a unique SKU within this product",
      path: ["variants"],
    },
  )
  .refine(
    (product) => Object.keys(product).length > 0,
    {
      message: "Provide at least one field to update",
    },
  );

export type CreateProductInput = z.infer<
  typeof createProductSchema
>;

export type UpdateProductInput = z.infer<
  typeof updateProductSchema
>;
export const adminProductListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  status: z.enum(["active", "draft", "all"]).optional().default("all"),
  audience: z.enum(["men", "women", "unisex", "accessories"]).optional(),
}).strict();

export type AdminProductListQuery = z.infer<typeof adminProductListQuerySchema>;

export const productListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  size: z.string().trim().max(30).optional(),
  color: z.string().trim().max(50).optional(),
  sortBy: z.enum(["newest", "price_asc", "price_desc", "name_asc"]).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  newArrival: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
}).strict().refine(v => v.minPrice === undefined || v.maxPrice === undefined || v.minPrice <= v.maxPrice, { message: "minPrice must be less than or equal to maxPrice", path: ["minPrice"] });
