
import rateLimit from "express-rate-limit";
import { createHash } from "node:crypto";
import type { Request, Response, NextFunction } from "express";

import { AppError } from "../common/AppError.js";
import { env } from "../config/env.js";

type LimiterOptions = {
  windowMs: number;
  limit: number;
  message: string;
  code: string;
  skipSuccessfulRequests?: boolean;
};

function createLimiter(options: LimiterOptions) {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,

    standardHeaders: "draft-8",
    legacyHeaders: false,

    skipSuccessfulRequests:
      options.skipSuccessfulRequests ?? false,

    // Avoid rate-limit interference during automated tests.
    skip: (req) =>
      env.NODE_ENV === "test",

    // Forward errors to the central Express error handler.
    handler: (
      _req: Request,
      _res: Response,
      next: NextFunction,
    ) => {
      next(
        new AppError(
          429,
          options.message,
          options.code,
        ),
      );
    },
  });
}

/**
 * General API protection.
 * Apply to API routes, not static assets.
 */
export const apiRateLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  message: "Too many requests. Please try again later.",
  code: "API_RATE_LIMITED",
});

/** Bounded protection for the public Razorpay webhook endpoint. */
export const webhookRateLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 120,
  message: "Too many webhook requests. Please try again later.",
  code: "WEBHOOK_RATE_LIMITED",
});

/**
 * Registration protection:
 * Maximum 10 attempts per hour per client IP.
 */
export const registerRateLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  message: "Too many sign-up attempts. Please try again later.",
  code: "REGISTER_RATE_LIMITED",
});

/**
 * Login protection:
 * Successful responses are removed from the request counter.
 * Failed attempts remain counted.
 */
export const loginRateLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: "Too many login attempts. Please try again later.",
  code: "LOGIN_RATE_LIMITED",
  skipSuccessfulRequests: true,
});

/**
 * General authentication protection.
 * Use for OTP, password reset, and similar sensitive endpoints.
 */
export const authRateLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message:
    "Too many authentication attempts. Please wait and try again.",
  code: "AUTH_RATE_LIMITED",
  skipSuccessfulRequests: true,
});

/** Logout must remain available even after failed refresh/social attempts. */
export const logoutRateLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  message: "Too many logout requests. Please wait before trying again.",
  code: "LOGOUT_RATE_LIMITED",
});

/** Password reset requests are counted even when the response is generic/successful. */
export const passwordResetRateLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  message: "Too many password reset requests. Please try again later.",
  code: "PASSWORD_RESET_RATE_LIMITED",
  skipSuccessfulRequests: false,
});

export const staffInviteRateLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  message: "Too many staff invitations. Please try again later.",
  code: "STAFF_INVITE_RATE_LIMITED",
  skipSuccessfulRequests: false,
});

/** Secondary login throttle keyed by a one-way email hash, in addition to the IP limiter. */
export const loginEmailRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  skip: (_req) => env.NODE_ENV === "test",
  keyGenerator: (req) => createHash("sha256").update(String(req.body?.email ?? "").trim().toLowerCase()).digest("hex"),
  handler: (_req, _res, next) => next(new AppError(429, "Too many login attempts. Please wait before trying again.", "LOGIN_EMAIL_RATE_LIMITED")),
});

export const productSearchRateLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 60,
  message: "Too many searches. Please try again later.",
  code: "SEARCH_RATE_LIMITED",
});
