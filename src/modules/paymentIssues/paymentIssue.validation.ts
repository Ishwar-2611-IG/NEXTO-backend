import { z } from "zod";

export const listSchema = z.object({ status: z.enum(["open", "investigating", "resolved", "auto_refund_requested"]).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).strict();
export const resolveSchema = z.object({ status: z.enum(["investigating", "resolved", "auto_refund_requested"]), resolution: z.string().trim().max(1000).default("") }).strict();

