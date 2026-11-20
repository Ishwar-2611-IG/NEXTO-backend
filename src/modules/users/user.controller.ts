
import type { Request, Response } from "express";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";

import { AppError } from "../../common/AppError.js";
import { logger } from "../../common/logger.js";
import { asyncHandler } from "../../common/asyncHandler.js";
import {
  getCurrentUser,
  loginUser,
  registerUser,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserSessions,
  changeUserPassword,
  BCRYPT_ROUNDS,
  createAccessToken,
  createRefreshSession,
  toPublicUser,
  type UserDocument,
} from "./user.service.js";
import { authenticateSocial } from "./socialAuth.service.js";
import { allowedOrigins, env, isProd } from "../../config/env.js";
import { User } from "./user.model.js";
import { PasswordReset } from "./passwordReset.model.js";
import { StaffInvite } from "../admin/staffInvite.model.js";
import { sendTransactionalEmail } from "../../common/email.js";
import { RefreshSession } from "./refreshSession.model.js";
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
      apple: env.APPLE_AUTH_ENABLED && Boolean(env.APPLE_CLIENT_ID),
    },
  });
});

export const googleAuthController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const result = await authenticateSocial("google", req.body.idToken);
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

const hashOneTimeToken = (value: string) => createHash("sha256").update(value).digest("hex");

export const forgotPasswordController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const email = String(req.body.email).trim().toLowerCase();
  const user = await User.findOne({ email, isActive: true }).exec();
  if (user) {
    const rawToken = randomBytes(32).toString("base64url");
    await PasswordReset.deleteMany({ userId: user._id, usedAt: null }).exec();
    await PasswordReset.create({ userId: user._id, tokenHash: hashOneTimeToken(rawToken), expiresAt: new Date(Date.now() + 30 * 60 * 1000) });
    const resetUrl = `${env.FRONTEND_BASE_URL ?? env.CLIENT_ORIGINS[0]}/reset-password?token=${encodeURIComponent(rawToken)}`;
    try { await sendTransactionalEmail(user.email, "Reset your NEXTO password", `<p>We received a request to reset your NEXTO password.</p><p><a href="${resetUrl}">Reset password</a></p><p>This link expires in 30 minutes. If you did not request this, ignore this email.</p>`); }
    catch (error) { logger.error("password_reset_email_failed", { userId: user._id.toString(), code: error instanceof AppError ? error.code : "EMAIL_ERROR" }); }
  }
  res.status(200).json({ success: true, message: "If an active account exists for that email, password reset instructions will be sent." });
});

export const resetPasswordController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const reset = await PasswordReset.findOneAndUpdate({ tokenHash: hashOneTimeToken(req.body.token), usedAt: null, expiresAt: { $gt: new Date() } }, { $set: { usedAt: new Date() } }, { new: true }).exec();
  if (!reset) throw AppError.badRequest("This password reset link is invalid or expired", "RESET_TOKEN_INVALID");
  const user = await User.findById(reset.userId).exec();
  if (!user || !user.isActive) throw AppError.badRequest("This password reset link is invalid or expired", "RESET_TOKEN_INVALID");
  user.passwordHash = await bcrypt.hash(req.body.newPassword, BCRYPT_ROUNDS);
  user.mustChangePassword = false;
  user.tokenVersion += 1;
  await user.save();
  await PasswordReset.updateMany({ userId: user._id, usedAt: null }, { $set: { usedAt: new Date() } }).exec();
  await RefreshSession.updateMany({ userId: user._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } }).exec();
  res.status(200).json({ success: true, message: "Password reset successfully. Please sign in with your new password." });
});

export const acceptStaffInviteController = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const invite = await StaffInvite.findOneAndUpdate({ tokenHash: hashOneTimeToken(req.body.token), acceptedAt: null, expiresAt: { $gt: new Date() } }, { $set: { acceptedAt: new Date() } }, { new: true }).exec();
  if (!invite) throw AppError.badRequest("This staff invitation is invalid or expired", "INVITE_INVALID");
  if (await User.exists({ email: invite.email })) throw AppError.conflict("An account already exists for this email. Ask an administrator to manage its role.", "EMAIL_TAKEN");
  let user: UserDocument;
  try {
    user = await User.create({ name: req.body.name, email: invite.email, passwordHash: await bcrypt.hash(req.body.password, BCRYPT_ROUNDS), emailVerified: true, role: invite.role, isActive: true });
  } catch (error) {
    await StaffInvite.updateOne({ _id: invite._id }, { $set: { acceptedAt: null } }).exec();
    if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000) throw AppError.conflict("An account already exists for this email", "EMAIL_TAKEN");
    throw error;
  }
  await recordAuditEvent({ actorUserId: user._id.toString(), action: "staff.invitation_accepted", entityType: "user", entityId: user._id.toString(), metadata: { role: user.role } });
  const refreshToken = (await createRefreshSession(user._id.toString(), undefined, req.get("user-agent") ?? "")).token;
  setRefreshCookie(res, refreshToken);
  res.status(201).json({ success: true, data: { user: toPublicUser(user), accessToken: createAccessToken(user), tokenType: "Bearer", expiresIn: `${env.JWT_ACCESS_EXPIRES_MINUTES}m` } });
});
