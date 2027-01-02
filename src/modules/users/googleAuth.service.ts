import { createHash, randomBytes } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { AppError } from "../../common/AppError.js";
import { env } from "../../config/env.js";
import { logger } from "../../common/logger.js";
import { AuthIdentity } from "./authIdentity.model.js";
import { GoogleAuthChallenge } from "./googleAuthChallenge.model.js";
import { User } from "./user.model.js";
import { createAccessToken, createRefreshSession, toPublicUser } from "./user.service.js";

const CHALLENGE_LIFETIME = 10 * 60_000;
const digest = (nonce: string) => createHash("sha256").update(nonce).digest("hex");
const NONCE = /^[A-Za-z0-9_-]{43}$/;
const googleClient = new OAuth2Client();
type GoogleClaims = {
  sub: string;
  email?: string;
  email_verified?: boolean;
  hd?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  nonce?: string;
};

export function googleOrigin(origin: string | undefined, csrf: string | undefined, origins: string[]): string {
  if (!origin || !origins.includes(origin) || csrf !== "1") {
    throw AppError.forbidden("Google sign-in request failed origin validation", "CSRF_VALIDATION_FAILED");
  }
  return origin;
}

export async function issueGoogleChallenge(origin: string) {
  if (!env.GOOGLE_CLIENT_ID) throw AppError.notFound("Google sign-in is not enabled", "SOCIAL_LOGIN_DISABLED");
  const nonce = randomBytes(32).toString("base64url");
  await GoogleAuthChallenge.create({ _id: digest(nonce), origin, expiresAt: new Date(Date.now() + CHALLENGE_LIFETIME) });
  return { nonce, clientId: env.GOOGLE_CLIENT_ID };
}

export async function consumeGoogleChallenge(nonce: string | undefined, origin: string) {
  if (!nonce || !NONCE.test(nonce)) throw AppError.unauthorized("Google sign-in expired. Please try again.", "SOCIAL_CHALLENGE_INVALID");
  const consumed = await GoogleAuthChallenge.findOneAndDelete({ _id: digest(nonce), origin, expiresAt: { $gt: new Date() } }).exec();
  if (!consumed) throw AppError.unauthorized("Google sign-in expired. Please try again.", "SOCIAL_CHALLENGE_INVALID");
}

export function authoritativeGoogleEmail(claims: GoogleClaims): string {
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : undefined;
  const hostedDomain = typeof claims.hd === "string" && claims.hd.trim().length > 0;
  // For non-Gmail accounts without a Google Workspace hosted domain, Google may
  // have verified an external mailbox long ago and is not authoritative today.
  if (!email || claims.email_verified !== true || (!email.endsWith("@gmail.com") && !hostedDomain)) {
    throw AppError.unauthorized("Use email/password login for this email address.", "SOCIAL_EMAIL_NOT_VERIFIED");
  }
  return email;
}

export function assertGoogleCustomer(user: { role: string; isActive: boolean; mustChangePassword?: boolean } | null) {
  if (!user?.isActive || user.role !== "customer" || user.mustChangePassword) {
    throw AppError.unauthorized("Use your existing secure account login.", "ACCOUNT_UNAVAILABLE");
  }
}

function duplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

function existingAccountError() {
  return AppError.conflict("An account already exists for this email. Sign in with your password or use Forgot password.", "SOCIAL_ACCOUNT_EXISTS");
}

export async function authenticateGoogleClaims(claims: GoogleClaims) {
  // A Google subject, never a matching email, is the durable account identity.
  if (!claims.sub || typeof claims.sub !== "string" || claims.sub.length > 255) throw AppError.unauthorized("Google identity token is invalid", "SOCIAL_TOKEN_INVALID");
  const email = authoritativeGoogleEmail(claims);
  const identity = await AuthIdentity.findOne({ provider: "google", providerUserId: claims.sub }).exec();
  let user = identity ? await User.findById(identity.userId).exec() : null;
  if (identity) {
    assertGoogleCustomer(user);
  } else {
    if (await User.findOne({ email }).exec()) throw existingAccountError();
    const fallback = email.split("@")[0] ?? "";
    const name = (claims.name?.trim() || [claims.given_name, claims.family_name].filter(Boolean).join(" ").trim() || (fallback.length >= 2 ? fallback : "NEXTO Member")).slice(0, 80);
    try {
      // Atlas replica sets support transactions: no orphan customer/identity if
      // either write fails. Never attach an identity to a password/admin account.
      user = await User.db.transaction(async (session) => {
        const [created] = await User.create([{ name: name.length >= 2 ? name : "NEXTO Member", email, emailVerified: true, role: "customer", isActive: true }], { session });
        if (!created) throw new Error("Google customer creation failed");
        await AuthIdentity.create([{ userId: created._id, provider: "google", providerUserId: claims.sub, emailAtLogin: email }], { session });
        return created;
      });
    } catch (error) {
      if (!duplicateKey(error)) throw error;
      throw existingAccountError();
    }
  }
  if (!user) throw AppError.unauthorized("User account is unavailable", "ACCOUNT_UNAVAILABLE");
  logger.info("google_auth_success", { userId: user._id.toString() });
  return {
    user: toPublicUser(user),
    accessToken: createAccessToken(user),
    tokenType: "Bearer" as const,
    expiresIn: `${env.JWT_ACCESS_EXPIRES_MINUTES}m`,
    refreshToken: (await createRefreshSession(user._id.toString())).token,
  };
}

export async function authenticateGoogle(identityToken: string, origin: string) {
  const audience = env.GOOGLE_CLIENT_ID;
  if (!audience) throw AppError.notFound("Google sign-in is not enabled", "SOCIAL_LOGIN_DISABLED");
  let claims: GoogleClaims;
  try {
    // Google SDK validates signature, issuer, expiry and exact client audience.
    const ticket = await googleClient.verifyIdToken({ idToken: identityToken, audience });
    const payload = ticket.getPayload();
    if (!payload?.sub) throw new Error("Missing Google subject");
    claims = payload as GoogleClaims;
  } catch (error) {
    logger.warn("google_auth_token_rejected", { reason: error instanceof Error ? error.name : "unknown" });
    throw AppError.unauthorized("Google sign-in could not be verified. Please try again.", "SOCIAL_TOKEN_INVALID");
  }
  await consumeGoogleChallenge(claims.nonce, origin);
  return authenticateGoogleClaims(claims);
}
