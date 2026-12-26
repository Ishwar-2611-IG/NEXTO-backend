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
  registerController,
  refreshController,
  logoutController,
  logoutAllController,
  socialProvidersController,
  googleAuthController,
  appleAuthController,
  changePasswordController,
  forgotPasswordController,
  resetPasswordController,
  acceptStaffInviteController,
} from "./user.controller.js";

import {
  loginSchema,
  registerSchema,
  googleAuthSchema,
  appleAuthSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  acceptStaffInviteSchema,
} from "./user.validation.js";

const router = Router();

// Provider discovery is public; social token exchanges are rate-limited and strictly validated.
router.get("/providers", socialProvidersController);
router.post("/google", authRateLimiter, validate({ body: googleAuthSchema }), googleAuthController);
router.post("/apple", authRateLimiter, validate({ body: appleAuthSchema }), appleAuthController);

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

export default router;