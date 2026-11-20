
import { z } from "zod";

const ORDER_STATUSES = [
  "placed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
] as const;

const shippingAddressSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),

    phone: z
      .string()
      .trim()
      .regex(
        /^\+?[0-9]{10,15}$/,
        "Enter a valid phone number",
      ),

    addressLine1: z.string().trim().min(5).max(200),

    addressLine2: z
      .string()
      .trim()
      .max(200)
      .optional()
      .default(""),

    city: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    postalCode: z.string().trim().min(4).max(12),
    country: z.string().trim().min(2).max(100),
  })
  .strict();

export const createOrderSchema = z
  .object({
    shippingAddress: shippingAddressSchema,

    paymentMethod: z.enum(["cod", "razorpay"]),
    couponCode: z.string().trim().min(3).max(40).toUpperCase().optional(),
  })
  .strict();

export const adminOrderListSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),

    limit: z.coerce.number().int().min(1).max(100).default(20),

    status: z.enum(ORDER_STATUSES).optional(),
    paymentStatus: z.enum(["pending", "paid", "failed", "refunded"]).optional(),
    search: z.string().trim().max(120).optional(),
    createdFrom: z.iso.date().optional(),
    createdTo: z.iso.date().optional(),
  })
  .strict()
  .refine(
    (input) =>
      !input.createdFrom ||
      !input.createdTo ||
      input.createdFrom <= input.createdTo,
    { path: ["createdTo"], message: "End date must be on or after start date" },
  );

export const myOrderListSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const updateOrderStatusSchema = z
  .object({
    status: z.enum(ORDER_STATUSES),
    cancellationReason: z.string().trim().min(3).max(300).optional(),
  })
  .strict()
  .refine(
    (input) => input.status !== "cancelled" || Boolean(input.cancellationReason),
    { path: ["cancellationReason"], message: "A reason is required to cancel an order" },
  );

export const updateOrderTrackingSchema = z
  .object({
    carrier: z.string().trim().min(2).max(100),
    trackingNumber: z.string().trim().min(3).max(160),
  })
  .strict();

export type CreateOrderInput = z.infer<
  typeof createOrderSchema
>;

export type AdminOrderListInput = z.infer<
  typeof adminOrderListSchema
>;

export type UpdateOrderStatusInput = z.infer<
  typeof updateOrderStatusSchema
>;

export type UpdateOrderTrackingInput = z.infer<
  typeof updateOrderTrackingSchema
>;
