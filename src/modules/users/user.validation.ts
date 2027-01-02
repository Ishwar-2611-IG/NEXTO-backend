
import { z } from "zod";

// Normalize email before validating it.
const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Email is too long")
  .pipe(z.email("Please enter a valid email address"));

// bcrypt has a 72-byte input limit.
const passwordByteLimit = (value: string) =>
  new TextEncoder().encode(value).length <= 72;

const passwordSchema = z
  .string()
  .min(8, "Password must contain at least 8 characters")
  .refine(
    passwordByteLimit,
    "Password must not exceed 72 bytes"
  )
  .regex(/\p{L}/u, "Password must contain at least one letter")
  .regex(/\d/, "Password must contain at least one number");

// Reject unexpected fields such as role: "admin".
export const registerSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, "Name must contain at least 2 characters")
    .max(80, "Name cannot exceed 80 characters"),
  email: emailSchema,
  password: passwordSchema,
});

// Login checks credentials, not registration password composition.
export const loginSchema = z.strictObject({
  email: emailSchema,
  password: z
    .string()
    .min(1, "Password is required")
    .refine(
      passwordByteLimit,
      "Password must not exceed 72 bytes"
    ),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

// Customers may update display name only. Email and roles are account identity/security fields.
export const updateProfileSchema = z.strictObject({
  name: z.string().trim().min(2, "Enter at least two characters").max(80, "Name cannot exceed 80 characters"),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;


export const googleAuthSchema = z.strictObject({
  idToken: z.string().min(20).max(10000),
});

export const appleAuthSchema = z.strictObject({
  identityToken: z.string().min(20).max(10000),
  authorizationCode: z.string().max(4096).optional(),
  user: z.object({
    name: z.object({
      firstName: z.string().trim().max(80).optional(),
      lastName: z.string().trim().max(80).optional(),
    }).optional(),
    email: z.email().max(254).optional(),
  }).optional(),
});

export type GoogleAuthInput = z.infer<typeof googleAuthSchema>;
export type AppleAuthInput = z.infer<typeof appleAuthSchema>;

export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(72),
  newPassword: z.string().min(12).max(72).regex(/\p{L}/u, "Password must contain a letter").regex(/\d/, "Password must contain a number").regex(/[^\p{L}\d]/u, "Password must contain a symbol").refine(passwordByteLimit, "Password must not exceed 72 bytes"),
});

export const forgotPasswordSchema = z.strictObject({ email: emailSchema });
export const resetPasswordSchema = z.strictObject({
  token: z.string().min(32).max(200),
  newPassword: z.string().min(12).max(72).regex(/[A-Z]/).regex(/[a-z]/).regex(/\d/).regex(/[^A-Za-z0-9]/).refine(passwordByteLimit, "Password must not exceed 72 bytes"),
});
export const acceptStaffInviteSchema = z.strictObject({
  token: z.string().min(32).max(200),
  name: z.string().trim().min(2).max(80),
  password: z.string().min(12).max(72).regex(/[A-Z]/).regex(/[a-z]/).regex(/\d/).regex(/[^A-Za-z0-9]/).refine(passwordByteLimit, "Password must not exceed 72 bytes"),
});
