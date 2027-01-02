
import type { Request, Response } from "express";

import { AppError } from "../../common/AppError.js";
import { logger } from "../../common/logger.js";
import { asyncHandler } from "../../common/asyncHandler.js";
import {
  getCurrentUser,
  updateCurrentProfile,
  loginUser,
  registerUser,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserSessions,
  changeUserPassword,
  createAccessToken,
  createRefreshSession,
  toPublicUser,
} from "./user.service.js";
import { acceptStaffInvitation, requestPasswordReset, resetUserPassword } from "./accountRecovery.service.js";
import { authenticateSocial } from "./socialAuth.service.js";
import { authenticateGoogle, googleOrigin, issueGoogleChallenge } from "./googleAuth.service.js";
import { allowedOrigins, env, isProd } from "../../config/env.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";

const refreshCookieOptions = {
  httpOnly: true,
  secure: isProd,
  sameSite: (isProd ? "none" : "lax") as "none" | "lax",
  path: "/api/v1/auth",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

function assertRefreshCsrf(req: Request): void {
  if (!isProd) return;
  const origin = req.get("origin");
  if (!origin || !allowedOrigins.includes(origin) || req.get("x-nexto-csrf") !== "1") {
    throw AppError.forbidden("Refresh/logout request failed CSRF origin validation", "CSRF_VALIDATION_FAILED");
  }
}

function setRefreshCookie(res: Response, token: string) {
  res.cookie("nexto_refresh", token, refreshCookieOptions);
}

export const registerController = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const result = await registerUser(req.body);
    setRefreshCookie(res, result.refreshToken);
    const { refreshToken: _refreshToken, ...publicResult } = result;

    res.status(201).json({
      success: true,
      message: "Account registered successfully",
      data: publicResult,
    });
  }
);

export const loginController = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const result = await loginUser(req.body);
    setRefreshCookie(res, result.refreshToken);
    const { refreshToken: _refreshToken, ...publicResult } = result;

    res.status(200).json({
      success: true,
      message: "Login successful",
      data: publicResult,
    });
  }
);

export const meController = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const userId = req.auth?.userId;

    if (!userId) {
      throw AppError.unauthorized();
    }

    const user = await getCurrentUser(userId);

    res.status(200).json({
      success: true,
      message: "User profile retrieved successfully",
      data: { user },
    });
  }
);


export const updateProfileController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const userId = req.auth?.userId;
  if (!userId) throw AppError.unauthorized();
  const user = await updateCurrentProfile(userId, req.body);
  res.status(200).json({ success: true, message: "Profile updated", data: { user } });
});

export const refreshController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  assertRefreshCsrf(req);
  const result = await rotateRefreshToken(req.cookies?.nexto_refresh, req.get("user-agent") ?? "");
  setRefreshCookie(res, result.refreshToken);
  const { refreshToken: _refreshToken, ...publicResult } = result;
  res.status(200).json({ success: true, message: "Session refreshed", data: publicResult });
});

export const logoutController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  assertRefreshCsrf(req);
  await revokeRefreshToken(req.cookies?.nexto_refresh);
  res.clearCookie("nexto_refresh", { httpOnly: true, secure: isProd, sameSite: (isProd ? "none" : "lax") as "none" | "lax", path: "/api/v1/auth" });
  res.status(200).json({ success: true, message: "Logged out successfully" });
});

export const logoutAllController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const userId = req.auth?.userId;
  if (!userId) throw AppError.unauthorized();
  await revokeAllUserSessions(userId);
  res.clearCookie("nexto_refresh", { httpOnly: true, secure: isProd, sameSite: (isProd ? "none" : "lax") as "none" | "lax", path: "/api/v1/auth" });
  res.status(200).json({ success: true, message: "All sessions revoked. Please sign in again on other devices." });
});


export const socialProvidersController = asyncHandler(async (_req: Request, res: Response): Promise<void> => {
  res.status(200).json({
    success: true,
    data: {
      google: Boolean(env.GOOGLE_CLIENT_ID),
      apple: false,
    },
  });
});

export const googleChallengeController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const origin = googleOrigin(req.get("origin"), req.get("x-nexto-csrf"), allowedOrigins);
  const result = await issueGoogleChallenge(origin);
  res.set("Cache-Control", "no-store");
  res.status(200).json({ success: true, data: result });
});

export const googleAuthController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const origin = googleOrigin(req.get("origin"), req.get("x-nexto-csrf"), allowedOrigins);
  const result = await authenticateGoogle(req.body.idToken, origin);
  res.set("Cache-Control", "no-store");
  setRefreshCookie(res, result.refreshToken);
  const { refreshToken: _refreshToken, ...publicResult } = result;
  res.status(200).json({ success: true, message: "Google sign-in successful", data: publicResult });
});

export const appleAuthController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const firstName = req.body.user?.name?.firstName ?? "";
  const lastName = req.body.user?.name?.lastName ?? "";
  const profileName = [firstName, lastName].filter(Boolean).join(" ").trim() || undefined;
  const result = await authenticateSocial("apple", req.body.identityToken, profileName);
  setRefreshCookie(res, result.refreshToken);
  const { refreshToken: _refreshToken, ...publicResult } = result;
  res.status(200).json({ success: true, message: "Apple sign-in successful", data: publicResult });
});

export const changePasswordController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const userId = req.auth?.userId;
  if (!userId) throw AppError.unauthorized();
  const result = await changeUserPassword(userId, req.body.currentPassword, req.body.newPassword);
  setRefreshCookie(res, result.refreshToken);
  const { refreshToken: _refreshToken, ...publicResult } = result;
  res.status(200).json({ success: true, message: "Password updated successfully", data: publicResult });
});

export const forgotPasswordController = asyncHandler(async (req, res) => {
  await requestPasswordReset(String(req.body.email).trim().toLowerCase());
  res.status(200).json({ success: true, message: "If an active account exists for that email, password reset instructions will be sent." });
});

export const resetPasswordController = asyncHandler(async (req, res) => {
  await resetUserPassword(req.body.token, req.body.newPassword);
  res.status(200).json({ success: true, message: "Password reset successfully. Please sign in with your new password." });
});

export const acceptStaffInviteController = asyncHandler(async (req, res) => {
  const user = await acceptStaffInvitation(req.body.token, req.body.name, req.body.password);
  await recordAuditEvent({ actorUserId: user._id.toString(), action: "staff.invitation_accepted", entityType: "user", entityId: user._id.toString(), metadata: { role: user.role } });
  const refreshToken = (await createRefreshSession(user._id.toString(), undefined, req.get("user-agent") ?? "")).token;
  setRefreshCookie(res, refreshToken);
  res.status(201).json({ success: true, data: { user: toPublicUser(user), accessToken: createAccessToken(user), tokenType: "Bearer", expiresIn: `${env.JWT_ACCESS_EXPIRES_MINUTES}m` } });
});
