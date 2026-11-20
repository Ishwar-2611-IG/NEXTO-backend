import { z } from "zod";

export const wishlistProductSchema = z.object({
  productId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid product ID"),
}).strict();

export type WishlistProductInput = z.infer<typeof wishlistProductSchema>;
