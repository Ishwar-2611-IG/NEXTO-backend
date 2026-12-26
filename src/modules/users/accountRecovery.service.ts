import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { AppError } from "../../common/AppError.js";
import { logger } from "../../common/logger.js";
import { sendTransactionalEmail } from "../../common/email.js";
import { env } from "../../config/env.js";
import { StaffInvite } from "../admin/staffInvite.model.js";
import { User } from "./user.model.js";
import { PasswordReset } from "./passwordReset.model.js";
import { RefreshSession } from "./refreshSession.model.js";
import { BCRYPT_ROUNDS } from "./user.service.js";

const hashOneTimeToken = (value: string) => createHash("sha256").update(value).digest("hex");

export async function requestPasswordReset(email: string) {
  const user = await User.findOne({ email, isActive: true }).exec();
  if (user) {
    const rawToken = randomBytes(32).toString("base64url");
    await PasswordReset.deleteMany({ userId: user._id, usedAt: null }).exec();
    await PasswordReset.create({ userId: user._id, tokenHash: hashOneTimeToken(rawToken), expiresAt: new Date(Date.now() + 30 * 60 * 1000) });
    const resetUrl = `${env.FRONTEND_BASE_URL ?? env.CLIENT_ORIGINS[0]}/reset-password?token=${encodeURIComponent(rawToken)}`;
    try { await sendTransactionalEmail(user.email, "Reset your NEXTO password", `<p>We received a request to reset your NEXTO password.</p><p><a href="${resetUrl}">Reset password</a></p><p>This link expires in 30 minutes. If you did not request this, ignore this email.</p>`); }
    catch (error) { logger.error("password_reset_email_failed", { userId: user._id.toString(), code: error instanceof AppError ? error.code : "EMAIL_ERROR" }); }
  }
}

export async function resetUserPassword(token: string, newPassword: string) {
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await User.db.transaction(async (session) => {
    const reset = await PasswordReset.findOneAndUpdate({ tokenHash: hashOneTimeToken(token), usedAt: null, expiresAt: { $gt: new Date() } }, { $set: { usedAt: new Date() } }, { new: true }).session(session).exec();
    if (!reset) throw AppError.badRequest("This password reset link is invalid or expired", "RESET_TOKEN_INVALID");
    const user = await User.findById(reset.userId).session(session).exec();
    if (!user || !user.isActive) throw AppError.badRequest("This password reset link is invalid or expired", "RESET_TOKEN_INVALID");
    user.passwordHash = passwordHash;
    user.mustChangePassword = false;
    user.tokenVersion += 1;
    await user.save({ session });
    await PasswordReset.updateMany({ userId: user._id, usedAt: null }, { $set: { usedAt: new Date() } }).session(session).exec();
    await RefreshSession.updateMany({ userId: user._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } }).session(session).exec();
  });
}

export async function acceptStaffInvitation(token: string, name: string, password: string) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  try {
    return await User.db.transaction(async (session) => {
      const invite = await StaffInvite.findOneAndUpdate({ tokenHash: hashOneTimeToken(token), acceptedAt: null, expiresAt: { $gt: new Date() } }, { $set: { acceptedAt: new Date() } }, { new: true }).session(session).exec();
      if (!invite) throw AppError.badRequest("This staff invitation is invalid or expired", "INVITE_INVALID");
      if (await User.exists({ email: invite.email }).session(session)) throw AppError.conflict("An account already exists for this email. Ask an administrator to manage its role.", "EMAIL_TAKEN");
      const [user] = await User.create([{ name, email: invite.email, passwordHash, emailVerified: true, role: invite.role, isActive: true }], { session });
      if (!user) throw new AppError(500, "Staff account creation failed");
      return user;
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      throw AppError.conflict("An account already exists for this email", "EMAIL_TAKEN");
    }
    throw error;
  }
}
