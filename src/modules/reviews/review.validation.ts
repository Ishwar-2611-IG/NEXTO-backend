import { z } from "zod";

export const createReviewSchema = z.object({
  productId: z.string().regex(/^[a-f\d]{24}$/i),
  orderId: z.string().regex(/^[a-f\d]{24}$/i),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(120).optional().default(""),
  comment: z.string().trim().min(5).max(3000),
}).strict();

export const updateReviewSchema = z.object({
  rating: z.number().int().min(1).max(5).optional(),
  title: z.string().trim().max(120).optional(),
  comment: z.string().trim().min(5).max(3000).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "Provide at least one field to update");

export const reviewListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  isApproved: z.enum(["true", "false"]).optional(),
}).strict();

export const moderateReviewSchema = z.union([
  z.object({
    isApproved: z.boolean(),
  }).strict(),
  z.object({
    action: z.enum(["approve", "reject", "flag"]),
  }).strict(),
]);

export type CreateReviewInput = z.infer<typeof createReviewSchema>;
export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;
