import { z } from "zod";

const addressFields = {
  label: z.string().trim().min(2).max(40).optional().default("Home"),
  fullName: z.string().trim().min(2).max(100),
  phone: z.string().trim().regex(/^\+?[0-9]{10,15}$/),
  addressLine1: z.string().trim().min(5).max(200),
  addressLine2: z.string().trim().max(200).optional().default(""),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  postalCode: z.string().trim().min(4).max(12),
  country: z.string().trim().min(2).max(100),
  isDefault: z.boolean().optional().default(false),
};
export const createAddressSchema = z.object(addressFields).strict();
export const updateAddressSchema = z.object({
  label: z.string().trim().min(2).max(40).optional(),
  fullName: addressFields.fullName.optional(),
  phone: addressFields.phone.optional(),
  addressLine1: addressFields.addressLine1.optional(),
  addressLine2: z.string().trim().max(200).optional(),
  city: addressFields.city.optional(),
  state: addressFields.state.optional(),
  postalCode: addressFields.postalCode.optional(),
  country: addressFields.country.optional(),
  isDefault: z.boolean().optional(),
}).strict().refine((v) => Object.values(v).some((value) => value !== undefined), "Provide at least one field to update");
export type CreateAddressInput = z.infer<typeof createAddressSchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
