import { z } from "zod";
import { USER_ROLES } from "../users/user.model.js";

export const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(["active", "blocked"]).optional(),
}).strict();

export const statusSchema = z.strictObject({ isActive: z.boolean() });

export const roleSchema = z.strictObject({ role: z.enum(USER_ROLES) });

export const customerNoteSchema = z.strictObject({
  text: z.string().trim().min(3).max(2000),
});

export const inviteSchema = z.strictObject({ email: z.string().trim().toLowerCase().pipe(z.email().max(254)), role: z.enum(["support", "inventory_manager"]) });

export const staffListSchema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) }).strict();
