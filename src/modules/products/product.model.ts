
import { Schema, model, Types, type InferSchemaType } from "mongoose";
const productImageSchema = new Schema(
  {
    url: {
      type: String,
      required: [true, "Image URL is required"],
      trim: true,
    },
    alt: {
      type: String,
      trim: true,
      maxlength: 200,
      default: "",
    },
    publicId: {
      type: String,
      trim: true,
      default: undefined,
    },
  },
  { _id: false }
);

const productVariantSchema = new Schema(
  {
    sku: {
      type: String,
      required: [true, "SKU is required"],
      trim: true,
      uppercase: true,
    },
    size: {
      type: String,
      required: [true, "Product size is required"],
      trim: true,
    },
    color: {
      type: String,
      required: [true, "Product color is required"],
      trim: true,
    },
    // Variant overrides are optional for backwards compatibility with existing products.
    pricePaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: undefined },
    compareAtPricePaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: undefined },
    barcode: { type: String, trim: true, maxlength: 80, default: undefined },
    weightGrams: { type: Number, min: 0, validate: Number.isSafeInteger, default: undefined },
    images: { type: [productImageSchema], default: [] },
    stock: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "Stock must be a whole number",
      },
    },
    lowStockThreshold: {
      type: Number,
      min: 0,
      max: 100000,
      default: 5,
      validate: Number.isSafeInteger,
    },
  },
  { _id: false }
);

const productSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, "Product name is required"],
      trim: true,
      minlength: 2,
      maxlength: 160,
    },
    slug: {
      type: String,
      required: [true, "Product slug is required"],
      trim: true,
      lowercase: true,
      maxlength: 180,
    },
    description: {
      type: String,
      required: [true, "Product description is required"],
      trim: true,
      maxlength: 5000,
    },
    metaTitle: { type: String, trim: true, maxlength: 70, default: "" },
    metaDescription: { type: String, trim: true, maxlength: 320, default: "" },
    ogImage: { type: String, trim: true, maxlength: 2000, default: "" },
    slugHistory: { type: [String], default: [] },
    tags: { type: [String], default: [], validate: (tags: string[]) => tags.length <= 30 },
    material: { type: String, trim: true, maxlength: 200, default: "" },
    fitType: { type: String, enum: ["Slim", "Regular", "Relaxed", "Oversized"], default: "Regular" },
    careInstructions: {
      type: [{
        icon: { type: String, enum: ["wash", "iron", "dry", "bleach", "warning"], required: true },
        text: { type: String, trim: true, maxlength: 200, required: true },
      }],
      default: [],
    },
    price: {
      type: Number,
      required: [true, "Product price is required"],
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Price must be a whole number of paise",
      },
    },
    salePricePaise: { type: Number, min: 0, validate: Number.isSafeInteger, default: undefined },
    saleStartsAt: { type: Date, default: undefined },
    saleEndsAt: { type: Date, default: undefined },
    compareAtPrice: {
      type: Number,
      min: 0,
      validate: {
        validator: (value: number | undefined) =>
          value === undefined || Number.isSafeInteger(value),
        message: "Compare-at price must be a whole number of paise",
      },
    },
    category: {
      type: String,
      required: [true, "Product category is required"],
      trim: true,
      maxlength: 80,
    },
    audience: { type: String, enum: ["men", "women", "unisex", "accessories"], default: "unisex", index: true },
    
categoryId: {
  type: Schema.Types.ObjectId,
  ref: "Category",
  default: undefined,
},

    images: {
      type: [productImageSchema],
      default: [],
      validate: {
        validator: (images: unknown[]) => images.length <= 10,
        message: "A product can have at most 10 images",
      },
    },
    variants: {
      type: [productVariantSchema],
      required: true,
      validate: {
        validator: (variants: unknown[]) => variants.length > 0,
        message: "A product must have at least one variant",
      },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    status: { type: String, enum: ["draft", "active"], default: "active", index: true },
    featured: { type: Boolean, default: false, index: true },
    newArrival: { type: Boolean, default: false, index: true },
    availableFrom: { type: Date, default: undefined },
    averageRating: {
      type: Number,
      min: 0,
      max: 5,
      default: 0,
    },
    reviewCount: {
      type: Number,
      min: 0,
      default: 0,
      validate: Number.isInteger,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

productSchema.index({ slug: 1 }, { unique: true });
productSchema.index({ slugHistory: 1 }, { unique: true, partialFilterExpression: { "slugHistory.0": { $exists: true } } });
productSchema.index({ isActive: 1, createdAt: -1 });
productSchema.index({ isActive: 1, featured: 1, createdAt: -1 });
productSchema.index({ isActive: 1, newArrival: 1, availableFrom: 1 });

// ─── Clothing-specific filter indexes ────────────────────────────────────────

// Multi-key index on embedded variant array — enables efficient size+color filtering.
// MongoDB automatically explodes array values into separate index entries.
productSchema.index({ "variants.size": 1, "variants.color": 1, isActive: 1 });

// Price range filtering (min/max price slider on catalog page).
productSchema.index({ price: 1, isActive: 1 });

// Category page queries — categoryId + isActive + sort by date.
productSchema.index({ categoryId: 1, isActive: 1, createdAt: -1 });

// Text index replaces the slow regex $or scan in getProducts().
// Weighted: name matches rank higher than description matches.
productSchema.index(
  { name: "text", description: "text", category: "text" },
  { weights: { name: 10, category: 5, description: 1 }, name: "product_text_search" }
);

// Normal JavaScript arrays are accepted for images and variants.
export interface ProductInputData {
  name: string;
  slug: string;
  description: string;
  metaTitle: string;
  metaDescription: string;
  ogImage: string;
  tags: string[];
  material: string;
  fitType: "Slim" | "Regular" | "Relaxed" | "Oversized";
  careInstructions: Array<{ icon: "wash" | "iron" | "dry" | "bleach" | "warning"; text: string }>;
  price: number;
  compareAtPrice?: number;
  salePricePaise?: number | null;
  saleStartsAt?: Date | null;
  saleEndsAt?: Date | null;
  category: string;
  audience: "men" | "women" | "unisex" | "accessories";
  categoryId?: Types.ObjectId;
  images: Array<{
        url: string;
        alt: string;
        publicId?: string | undefined;
    }>;
  variants: Array<{
    sku: string;
    size: string;
    color: string;
    stock: number;
    pricePaise?: number | undefined;
    compareAtPricePaise?: number | undefined;
    barcode?: string | undefined;
    weightGrams?: number | undefined;
    images?: Array<{ url: string; alt?: string | undefined; publicId?: string | undefined }> | undefined;
  }>;
  isActive: boolean;
  status: "draft" | "active";
  featured: boolean;
  newArrival: boolean;
  availableFrom?: Date;
}

export type ProductData = InferSchemaType<typeof productSchema>;

export const Product = model("Product", productSchema);
