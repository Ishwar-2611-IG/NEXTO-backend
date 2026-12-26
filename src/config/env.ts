import dotenv from "dotenv";
import { logger } from "../common/logger.js";
import { z } from "zod";

// Unit and integration tests receive isolated configuration from their runner.
if (process.env.NODE_ENV !== "test") dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  METRICS_TOKEN: z.string().min(32).optional(),
  FRONTEND_BASE_URL: z.string().url().optional(),

  // OAuth provider configuration. Google is enabled when GOOGLE_CLIENT_ID is set.
  GOOGLE_CLIENT_ID: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().min(1).optional()),
  APPLE_AUTH_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  APPLE_CLIENT_ID: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().min(1).optional()),
  APPLE_TEAM_ID: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().min(1).optional()),
  APPLE_KEY_ID: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().min(1).optional()),
  APPLE_PRIVATE_KEY: z.preprocess((value) => value === "" ? undefined : value, z.string().min(1).optional()),
  APPLE_REDIRECT_URI: z.preprocess((value) => value === "" ? undefined : value, z.string().url().optional()),
  ADMIN_EMAIL: z.preprocess((value) => value === "" ? undefined : value, z.email().default("admin8033@gmail.com")),
  ADMIN_PASSWORD: z.preprocess((value) => value === "" ? undefined : value, z.string().min(11).max(72).regex(/\p{L}/u).regex(/\d/).regex(/[^\p{L}\d]/u).refine((value) => new TextEncoder().encode(value).length <= 72).optional()),
  RESEND_API_KEY: z.preprocess((value) => value === "" ? undefined : value, z.string().min(20).optional()),
  EMAIL_FROM: z.preprocess((value) => value === "" ? undefined : value, z.string().min(3).optional()),

  MONGODB_URI: z
    .string()
    .regex(/^mongodb(\+srv)?:\/\//, "must start with mongodb:// or mongodb+srv://"),

  JWT_ACCESS_SECRET: z.string().min(32, "must be at least 32 characters"),
  // Lower this to 15 once refresh tokens exist
  JWT_ACCESS_EXPIRES_MINUTES: z.coerce.number().int().min(5).max(60).default(15),

  RAZORPAY_KEY_ID: z.string().min(1),
  RAZORPAY_KEY_SECRET: z.string().min(1),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(1),

  CLOUDINARY_CLOUD_NAME: z.string().min(1),
  CLOUDINARY_API_KEY: z.string().min(1),
  CLOUDINARY_API_SECRET: z.string().min(1),   

  // Comma separated, e.g. "http://localhost:5173,https://myshop.vercel.app"
  // Each entry must be a full origin. "*" is rejected on purpose.
  CLIENT_ORIGINS: z
    .string()
    .min(1)
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim().replace(/\/+$/, ""))
        .filter(Boolean)
    )
    .pipe(z.array(z.string().url()).min(1, "at least one origin is required")),

  // Number of proxies in front of the app. 0 locally, 1 on Render or Railway.
  // Never use "true": it lets clients spoof their IP and bypass rate limiting.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
}).superRefine((value, context) => {
  if (Boolean(value.RESEND_API_KEY) !== Boolean(value.EMAIL_FROM)) {
    context.addIssue({ code: "custom", path: ["RESEND_API_KEY"], message: "RESEND_API_KEY and EMAIL_FROM must be configured together" });
  }
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  // Only field names and messages are printed, never the values
  logger.error("invalid_environment_configuration", { fieldErrors: result.error.flatten().fieldErrors });
  throw new Error("Environment validation failed");
}

if (result.data.NODE_ENV === "production") {
  const placeholderPattern = /replace[-_ ]with|change[-_ ](?:me|this)|example|your[-_ ]secret|your[-_ ]key|placeholder|dummy/i;
  const secretFields = ["JWT_ACCESS_SECRET", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const;
  const invalidSecrets = secretFields.filter((field) => placeholderPattern.test(result.data[field]));
  if (result.data.RAZORPAY_KEY_ID.startsWith("rzp_test_")) invalidSecrets.push("RAZORPAY_KEY_ID");
  const invalidOrigins = result.data.CLIENT_ORIGINS.filter((origin) => !origin.startsWith("https://"));
  const missingMetricsToken = !result.data.METRICS_TOKEN || placeholderPattern.test(result.data.METRICS_TOKEN);
  const appleConfigMissing = result.data.APPLE_AUTH_ENABLED && !result.data.APPLE_CLIENT_ID;
  if (invalidSecrets.length || invalidOrigins.length || missingMetricsToken || appleConfigMissing || /localhost|127\.0\.0\.1/i.test(result.data.MONGODB_URI)) {
    logger.error("invalid_production_environment_configuration", {
      placeholderSecretFields: invalidSecrets,
      nonHttpsClientOriginCount: invalidOrigins.length,
      localDatabaseUri: /localhost|127\.0\.0\.1/i.test(result.data.MONGODB_URI),
      metricsTokenConfigured: typeof result.data.METRICS_TOKEN === "string" && !placeholderPattern.test(result.data.METRICS_TOKEN),
      appleAuthEnabled: result.data.APPLE_AUTH_ENABLED,
      appleClientIdConfigured: Boolean(result.data.APPLE_CLIENT_ID),
    });
    throw new Error("Production environment security validation failed");
  }
}

export const env = result.data;
export const isProd = env.NODE_ENV === "production";
export const allowedOrigins = env.CLIENT_ORIGINS; // already an array of clean origins