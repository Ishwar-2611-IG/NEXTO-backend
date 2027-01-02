
import bcrypt from "bcrypt";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";

import { AppError } from "../../common/AppError.js";
import { env } from "../../config/env.js";
import { User } from "./user.model.js";
import { RefreshSession } from "./refreshSession.model.js";
import {
  loginSchema,
  registerSchema,
  type LoginInput,
  type RegisterInput,
  updateProfileSchema,
  type UpdateProfileInput,
} from "./user.validation.js";

export const BCRYPT_ROUNDS = 12;

const ACCESS_TOKEN_EXPIRY = `${env.JWT_ACCESS_EXPIRES_MINUTES}m` as const;
const DUMMY_PASSWORD_HASH_PROMISE = bcrypt.hash(randomBytes(32).toString("hex"), BCRYPT_ROUNDS);
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const hashRefreshToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createRefreshSession(userId: string, familyId: string = randomUUID(), userAgent = "") {
  const token = randomBytes(48).toString("base64url");
  const tokenHash = hashRefreshToken(token);
  await RefreshSession.create({ userId, tokenHash, familyId, expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS), userAgent: userAgent.slice(0, 500) });
  return { token, tokenHash, familyId };
}

// Infer the document type from the configured Mongoose model.
export type UserDocument = ReturnType<typeof User.hydrate>;

// Return only safe user fields. Never expose passwordHash.
export function toPublicUser(user: UserDocument) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword ?? false,
  };
}

export function createAccessToken(user: UserDocument): string {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      tokenVersion: user.tokenVersion ?? 0,
    },
    env.JWT_ACCESS_SECRET,
    {
      expiresIn: ACCESS_TOKEN_EXPIRY,
      algorithm: "HS256",
    },
  );
}

function isDuplicateEmailError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const dbError = error as {
    code?: unknown;
    keyPattern?: Record<string, unknown>;
    keyValue?: Record<string, unknown>;
  };

  return (
    dbError.code === 11000 &&
    (dbError.keyPattern?.email !== undefined ||
      dbError.keyValue?.email !== undefined)
  );
}

export async function registerUser(input: RegisterInput) {
  const result = registerSchema.safeParse(input);

  if (!result.success) {
    throw AppError.badRequest(
      "Invalid registration data",
      "VALIDATION_ERROR",
      result.error.flatten().fieldErrors
    );
  }

  const data = result.data;
  const email = data.email;

  const existingUser = await User.exists({ email });

  if (existingUser) {
    throw AppError.conflict(
      "An account with this email already exists",
      "EMAIL_TAKEN"
    );
  }

  const passwordHash = await bcrypt.hash(
    data.password,
    BCRYPT_ROUNDS
  );

  try {
    const user = await User.create({
      name: data.name,
      email,
      passwordHash,
      role: "customer",
    });

    return {
      user: toPublicUser(user),
      accessToken: createAccessToken(user),
      tokenType: "Bearer" as const,
      expiresIn: ACCESS_TOKEN_EXPIRY,
      refreshToken: (await createRefreshSession(user._id.toString())).token,
    };
  } catch (error: unknown) {
    if (isDuplicateEmailError(error)) {
      throw AppError.conflict(
        "An account with this email already exists",
        "EMAIL_TAKEN"
      );
    }

    throw error;
  }
}

export async function loginUser(input: LoginInput) {
  const result = loginSchema.safeParse(input);

  if (!result.success) {
    throw AppError.badRequest(
      "Invalid login data",
      "VALIDATION_ERROR",
      result.error.flatten().fieldErrors,
    );
  }

  const { email, password } = result.data;

  const user = await User.findOne({ email }).select("+passwordHash");
  const dummyHash = await DUMMY_PASSWORD_HASH_PROMISE;

  // A dummy comparison evens out timing, but must never authenticate a
  // social-only account or account whose password hash is missing.
  const passwordHash = user?.passwordHash;
  const hasPasswordHash = typeof passwordHash === "string" && passwordHash.length > 0;
  const normalizedHash = hasPasswordHash ? passwordHash : dummyHash;
  const passwordMatches = await bcrypt.compare(password, normalizedHash);

  if (!user || !user.isActive || !hasPasswordHash || !passwordMatches) {
    throw AppError.unauthorized(
      "Invalid email or password",
      "INVALID_CREDENTIALS",
    );
  }

  const accessToken = createAccessToken(user);

  return {
    user: toPublicUser(user),
    accessToken,
    tokenType: "Bearer",
    expiresIn: ACCESS_TOKEN_EXPIRY,
    refreshToken: (await createRefreshSession(user._id.toString())).token,
  };
}


export async function changeUserPassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await User.findById(userId).select("+passwordHash").exec();
  if (!user || !user.isActive || !user.passwordHash) throw AppError.unauthorized("Invalid account credentials", "INVALID_CREDENTIALS");
  const matches = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!matches) throw AppError.unauthorized("Current password is incorrect", "INVALID_CREDENTIALS");
  user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  user.mustChangePassword = false;
  user.tokenVersion += 1;
  await user.save();
  await RefreshSession.updateMany({ userId: user._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } }).exec();
  const refreshToken = (await createRefreshSession(user._id.toString())).token;
  return { user: toPublicUser(user), accessToken: createAccessToken(user), tokenType: "Bearer" as const, expiresIn: ACCESS_TOKEN_EXPIRY, refreshToken };
}

export async function updateCurrentProfile(userId: string, input: UpdateProfileInput) {
  const parsed = updateProfileSchema.safeParse(input);
  if (!parsed.success) throw AppError.badRequest("Invalid profile details", "VALIDATION_ERROR");
  const user = await User.findOneAndUpdate(
    { _id: userId, isActive: true, mustChangePassword: { $ne: true } },
    { $set: { name: parsed.data.name } },
    { new: true, runValidators: true },
  ).exec();
  if (!user) throw AppError.unauthorized("User account is unavailable", "ACCOUNT_UNAVAILABLE");
  return toPublicUser(user);
}

export async function getCurrentUser(userId: string) {
  const user = await User.findById(userId);

  if (!user || !user.isActive) {
    throw AppError.unauthorized(
      "User account is unavailable",
      "ACCOUNT_UNAVAILABLE"
    );
  }

  return toPublicUser(user);
}


/** Rotate refresh credentials. Reuse of a rotated token revokes its whole family. */
export async function rotateRefreshToken(rawToken: string | undefined, userAgent = "") {
  if (!rawToken || rawToken.length < 40 || rawToken.length > 200) throw AppError.unauthorized("Refresh session is invalid", "REFRESH_TOKEN_INVALID");
  const tokenHash = hashRefreshToken(rawToken);
  const session = await RefreshSession.findOne({ tokenHash }).exec();
  if (!session) throw AppError.unauthorized("Refresh session is invalid", "REFRESH_TOKEN_INVALID");
  if (session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
    if (session.revokedAt) await RefreshSession.updateMany({ familyId: session.familyId, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
    throw AppError.unauthorized("Refresh token is expired or has already been used", "REFRESH_TOKEN_REUSED");
  }
  const user = await User.findById(session.userId).exec();
  if (!user || !user.isActive) {
    await RefreshSession.updateMany({ familyId: session.familyId, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
    throw AppError.unauthorized("User account is unavailable", "ACCOUNT_UNAVAILABLE");
  }
  const next = await createRefreshSession(user._id.toString(), session.familyId, userAgent);
  const changed = await RefreshSession.updateOne({ _id: session._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date(), replacedByHash: next.tokenHash } });
  if (changed.modifiedCount !== 1) {
    await RefreshSession.updateMany({ familyId: session.familyId, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
    throw AppError.unauthorized("Refresh token reuse detected", "REFRESH_TOKEN_REUSED");
  }
  return { user: toPublicUser(user), accessToken: createAccessToken(user), tokenType: "Bearer" as const, expiresIn: ACCESS_TOKEN_EXPIRY, refreshToken: next.token };
}

export async function revokeRefreshToken(rawToken: string | undefined) {
  if (!rawToken) return;
  await RefreshSession.updateOne({ tokenHash: hashRefreshToken(rawToken), revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
}

/** Revoke every active refresh session and invalidate all access tokens. */
export async function revokeAllUserSessions(userId: string) {
  const user = await User.findByIdAndUpdate(userId, { $inc: { tokenVersion: 1 } }, { new: true }).exec();
  if (!user) throw AppError.notFound("User not found", "USER_NOT_FOUND");
  await RefreshSession.updateMany({ userId: user._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } }).exec();
  return { revoked: true };
}
