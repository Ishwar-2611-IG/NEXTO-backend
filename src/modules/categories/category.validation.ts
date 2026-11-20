
import { z } from "zod";

export const createCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Category name must contain at least 2 characters")
      .max(80, "Category name cannot exceed 80 characters"),

    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(2, "Category slug must contain at least 2 characters")
      .max(100, "Category slug cannot exceed 100 characters")
      .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Slug must contain lowercase letters, numbers, and hyphens only"
      ),

    description: z
      .string()
      .trim()
      .max(500, "Description cannot exceed 500 characters")
      .optional()
      .default(""),

    imageUrl: z
      .union([
        z.string().trim().url("Please provide a valid image URL"),
        z.literal(""),
      ])
      .optional()
      .default(""),

    thumbnailUrl: z.string().trim().max(2048).optional().default(""),
    bannerUrl: z.string().trim().max(2048).optional().default(""),
    parentId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    sortOrder: z.number().int().min(0).max(100000).optional().default(0),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const reorderCategoriesSchema = z.strictObject({
  categoryIds: z.array(z.string().regex(/^[a-f\d]{24}$/i))
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, "Category IDs must be unique"),
});

export type CreateCategoryInput = z.infer<
  typeof createCategorySchema
>;
