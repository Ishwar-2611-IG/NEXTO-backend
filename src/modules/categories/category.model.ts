
import { Schema, model, type InferSchemaType } from "mongoose";

const categorySchema = new Schema(
  {
    name: {
      type: String,
      required: [true, "Category name is required"],
      trim: true,
      minlength: 2,
      maxlength: 80,
    },

    slug: {
      type: String,
      required: [true, "Category slug is required"],
      trim: true,
      lowercase: true,
      maxlength: 100,
      match: [
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Slug must contain lowercase letters, numbers, and hyphens only",
      ],
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    imageUrl: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2048,
    },

    thumbnailUrl: { type: String, trim: true, default: "", maxlength: 2048 },
    bannerUrl: { type: String, trim: true, default: "", maxlength: 2048 },
    parentId: { type: Schema.Types.ObjectId, ref: "Category", default: undefined, index: true },
    sortOrder: { type: Number, min: 0, max: 100000, default: 0, validate: Number.isSafeInteger },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Prevent duplicate category URLs.
categorySchema.index({ slug: 1 }, { unique: true });

// Helps retrieve active categories efficiently.
categorySchema.index({ isActive: 1, name: 1 });
categorySchema.index({ parentId: 1, sortOrder: 1, name: 1 });

export type CategoryData = InferSchemaType<typeof categorySchema>;

export const Category = model("Category", categorySchema);
