import { Router } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import {
  loginRateLimiter,
  registerRateLimiter,
  authRateLimiter,
  logoutRateLimiter,
  passwordResetRateLimiter,
  loginEmailRateLimiter,
} from "../../middleware/rateLimiter.js";
import { validate } from "../../middleware/validate.js";

import {
  loginController,
  meController,
  updateProfileController,
  registerController,
  refreshController,
  logoutController,
  logoutAllController,
  socialProvidersController,
  googleAuthController,
  googleChallengeController,
  changePasswordController,
  forgotPasswordController,
  resetPasswordController,
  acceptStaffInviteController,
} from "./user.controller.js";

import {
  loginSchema,
  updateProfileSchema,
  registerSchema,
  googleAuthSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  acceptStaffInviteSchema,
} from "./user.validation.js";

const router = Router();

// Provider discovery is public; social token exchanges are rate-limited and strictly validated.
router.get("/providers", socialProvidersController);
router.post("/google/challenge", authRateLimiter, googleChallengeController);
router.post("/google", authRateLimiter, validate({ body: googleAuthSchema }), googleAuthController);
// Apple sign-in intentionally left unavailable; this release enables Google only.

// Register a new user.
router.post(
  "/register",
  registerRateLimiter,
  validate({ body: registerSchema }),
  registerController
);

// Log in an existing user.
router.post(
  "/login",
  loginRateLimiter,
  loginEmailRateLimiter,
  validate({ body: loginSchema }),
  loginController
);

// Rotate the httpOnly refresh cookie and issue a new short-lived access token.
router.post("/refresh", authRateLimiter, refreshController);
router.post("/logout", logoutRateLimiter, logoutController);
router.post("/logout-all", authenticate, authRateLimiter, logoutAllController);

router.post("/forgot-password", passwordResetRateLimiter, validate({ body: forgotPasswordSchema }), forgotPasswordController);
router.post("/reset-password", authRateLimiter, validate({ body: resetPasswordSchema }), resetPasswordController);
router.post("/accept-staff-invite", authRateLimiter, validate({ body: acceptStaffInviteSchema }), acceptStaffInviteController);

// Change password, including first-login password rotation for deploy-created admins.
router.post("/change-password", authenticate, authRateLimiter, validate({ body: changePasswordSchema }), changePasswordController);

// Get the currently authenticated user's profile.
router.get("/me", authenticate, meController);
router.patch("/me", authenticate, authRateLimiter, validate({ body: updateProfileSchema }), updateProfileController);

export default router;