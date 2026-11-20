import { z } from "zod";

const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,40}$/);

export const validateCouponSchema = z.object({
  code,
  subtotal: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), // paise
}).strict();

// Keep the reusable object shape free of object-level refinements. Zod 4
// does not allow .partial() to be called after .refine() has been applied.
//
// Base validators intentionally contain no `.default()` calls: in Zod 4 a
// `.default()` survives `.partial()` and would cause a PATCH to silently
// reset fields such as `isActive`, `perUserLimit`, and `minSubtotal`.
const baseCouponFields = {
  code,
  description: z.string().trim().max(300),
  discountType: z.enum(["percentage", "fixed"]),
  discountValue: z.number().int().min(1).max(100000000),
  minSubtotal: z.number().int().nonnegative(),
  maxDiscount: z.number().int().positive(),
  startsAt: z.coerce.date(),
  expiresAt: z.coerce.date(),
  usageLimit: z.number().int().positive(),
  perUserLimit: z.number().int().positive(),
  isActive: z.boolean(),
};

// Creation is the only place where defaults apply.
const createCouponFields = {
  ...baseCouponFields,
  description: baseCouponFields.description.optional().default(""),
  minSubtotal: baseCouponFields.minSubtotal.optional().default(0),
  maxDiscount: baseCouponFields.maxDiscount.optional(),
  usageLimit: baseCouponFields.usageLimit.optional(),
  perUserLimit: baseCouponFields.perUserLimit.optional().default(1),
  isActive: baseCouponFields.isActive.optional().default(true),
};

export const createCouponSchema = z.object(createCouponFields).strict()
  .refine((value) => value.expiresAt > value.startsAt, {
    message: "expiresAt must be after startsAt",
    path: ["expiresAt"],
  })
  .refine((value) => value.discountType !== "percentage" || value.discountValue <= 100, {
    message: "Percentage discount cannot exceed 100",
    path: ["discountValue"],
  });

// Build the PATCH schema from the unrefined shape, then apply PATCH-specific
// cross-field validation. Date ordering is checked when both dates are sent.
export const updateCouponSchema = z.object(baseCouponFields).partial().strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field to update")
  .refine(
    (value) => value.startsAt === undefined || value.expiresAt === undefined || value.expiresAt > value.startsAt,
    { message: "expiresAt must be after startsAt", path: ["expiresAt"] },
  )
  .refine(
    (value) => value.discountType !== "percentage" || value.discountValue === undefined || value.discountValue <= 100,
    { message: "Percentage discount cannot exceed 100", path: ["discountValue"] },
  );

export type CreateCouponInput = z.infer<typeof createCouponSchema>;
export type UpdateCouponInput = z.infer<typeof updateCouponSchema>;
