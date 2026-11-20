import { z } from "zod";
export const createRefundSchema = z.object({
  orderId: z.string().regex(/^[a-f\d]{24}$/i),
  amount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  reason: z.string().trim().min(3).max(500),
}).strict();
export type CreateRefundInput = z.infer<typeof createRefundSchema>;
