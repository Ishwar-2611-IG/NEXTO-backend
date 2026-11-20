import jwt, { type JwtPayload } from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { createPublicKey } from "node:crypto";
import { logger } from "../../common/logger.js";
import { AppError } from "../../common/AppError.js";
import { env } from "../../config/env.js";
import { User } from "./user.model.js";
import { AuthIdentity } from "./authIdentity.model.js";
import { createAccessToken, createRefreshSession, toPublicUser } from "./user.service.js";

type Provider = "google" | "apple";
type ProviderClaims = JwtPayload & {
  sub: string;
  email?: string;
  email_verified?: boolean | "true" | "false";
  name?: string;
  given_name?: string;
  family_name?: string;
};

type Jwk = { kid?: string; alg?: string; use?: string; kty?: string; n?: string; e?: string; [key: string]: unknown };
type JwksResponse = { keys?: Jwk[] };
const KEY_CACHE_TTL_MS = 60 * 60 * 1000;
const keyCache = new Map<Provider, { expiresAt: number; keys: Jwk[] }>();

const providerConfig = {
  apple: {
    url: "https://appleid.apple.com/auth/keys",
    issuer: ["https://appleid.apple.com"],
  },
} as const;

async function getAppleProviderKey(kid: string, forceRefresh = false): Promise<string> {
  const provider: Provider = "apple";
  const cached = keyCache.get(provider);
  let keys = !forceRefresh && cached && cached.expiresAt > Date.now() ? cached.keys : undefined;
  if (!keys) {
    const response = await fetch(providerConfig.apple.url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw AppError.unauthorized("Identity provider verification is temporarily unavailable", "SOCIAL_PROVIDER_UNAVAILABLE");
    const body = await response.json() as JwksResponse;
    if (!Array.isArray(body.keys)) throw AppError.unauthorized("Identity provider keys are invalid", "SOCIAL_TOKEN_INVALID");
    keys = body.keys;
    keyCache.set(provider, { keys, expiresAt: Date.now() + KEY_CACHE_TTL_MS });
  }
  const jwk = keys.find((item) => item.kid === kid && item.alg === "RS256" && item.use === "sig");
  if (!jwk) {
    keyCache.delete(provider);
    if (!forceRefresh) return getAppleProviderKey(kid, true);
    throw AppError.unauthorized("Identity token signing key is unknown", "SOCIAL_TOKEN_INVALID");
  }
  return createPublicKey({ key: jwk as any, format: "jwk" }).export({ type: "spki", format: "pem" }).toString();
}

async function verifyProviderToken(provider: Provider, token: string, audience: string): Promise<ProviderClaims> {
  const decoded = jwt.decode(token, { complete: true });
  if (!decoded || typeof decoded === "string" || decoded.header.alg !== "RS256" || typeof decoded.header.kid !== "string") {
    throw AppError.unauthorized("Identity token is invalid", "SOCIAL_TOKEN_INVALID");
  }
  if (provider !== "apple") {
    throw AppError.unauthorized("Unsupported token verification flow", "SOCIAL_TOKEN_INVALID");
  }
  const publicKey = await getAppleProviderKey(decoded.header.kid);
  const verified = jwt.verify(token, publicKey, {
    algorithms: ["RS256"],
    issuer: [...providerConfig.apple.issuer],
    audience,
    clockTolerance: 60,
  });
  if (typeof verified === "string" || !verified.sub || typeof verified.sub !== "string" || typeof verified.exp !== "number" || typeof verified.iat !== "number") {
    throw AppError.unauthorized("Identity token is invalid", "SOCIAL_TOKEN_INVALID");
  }
  return verified as ProviderClaims;
}

export function hasVerifiedProviderEmail(value: ProviderClaims["email_verified"]): boolean {
  return value === true || value === "true";
}

function normalizedEmail(value: string): string {
  return value.trim().toLowerCase();
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;
}

export function resetSocialKeyCacheForTests() {
  keyCache.clear();
}

export async function authenticateSocial(
  provider: Provider,
  identityToken: string,
  profileName?: string,
) {
  const audience = provider === "google" ? env.GOOGLE_CLIENT_ID : env.APPLE_CLIENT_ID;
  if (!audience || (provider === "apple" && !env.APPLE_AUTH_ENABLED)) {
    throw AppError.notFound(`${provider === "google" ? "Google" : "Apple"} sign-in is not enabled`, "SOCIAL_LOGIN_DISABLED");
  }

  let claims: ProviderClaims;
  try {
    if (provider === "google") {
      // Google's maintained official client verifies signature, issuer, expiry and audience.
      const ticket = await new OAuth2Client(audience).verifyIdToken({ idToken: identityToken, audience });
      const payload = ticket.getPayload();
      if (!payload || !payload.sub) throw AppError.unauthorized("Google identity token is invalid", "SOCIAL_TOKEN_INVALID");
      claims = payload as ProviderClaims;
    } else {
      claims = await verifyProviderToken(provider, identityToken, audience);
    }
  } catch (error) {
    logger.warn("social_auth_token_rejected", { provider, reason: error instanceof Error ? error.name : "unknown" });
    throw error;
  }

  const providerUserId = claims.sub;
  const email = typeof claims.email === "string" ? normalizedEmail(claims.email) : undefined;
  const emailVerified = hasVerifiedProviderEmail(claims.email_verified);

  // Apple may omit email and name after the first authorization. The stable subject
  // is authoritative for an already-linked identity, so look it up before requiring email.
  const existingIdentity = await AuthIdentity.findOne({ provider, providerUserId }).exec();
  if (existingIdentity) {
    const existingUser = await User.findById(existingIdentity.userId).exec();
    if (!existingUser || !existingUser.isActive) {
      throw AppError.unauthorized("User account is unavailable", "ACCOUNT_UNAVAILABLE");
    }
    if (email && emailVerified && existingIdentity.emailAtLogin !== email) {
      existingIdentity.emailAtLogin = email;
      await existingIdentity.save();
    }
    logger.info("social_auth_success", { provider, userId: existingUser._id.toString(), role: existingUser.role });
    return {
      user: toPublicUser(existingUser),
      accessToken: createAccessToken(existingUser),
      tokenType: "Bearer" as const,
      expiresIn: `${env.JWT_ACCESS_EXPIRES_MINUTES}m`,
      refreshToken: (await createRefreshSession(existingUser._id.toString())).token,
    };
  }

  // New links and account creation always require a verified provider email.
  if (!email || !emailVerified) {
    logger.warn("social_auth_email_unverified", { provider });
    throw AppError.unauthorized("The identity provider did not supply a verified email address", "SOCIAL_EMAIL_NOT_VERIFIED");
  }

  const emailName = email.split("@")[0] ?? "";
  const name = (profileName?.trim() || claims.name || [claims.given_name, claims.family_name].filter(Boolean).join(" ") || (emailName.length >= 2 ? emailName : "NEXTO Member")).slice(0, 80);

  let user = await User.findOne({ email }).exec();
  let createdUser = false;
  if (user) {
    if (!user.isActive) throw AppError.unauthorized("User account is unavailable", "ACCOUNT_UNAVAILABLE");
    user.emailVerified = true;
    await user.save();
  } else {
    try {
      user = await User.create({
        name,
        email,
        emailVerified: true,
        role: "customer",
        isActive: true,
        // passwordHash intentionally omitted for social-only accounts.
      });
      createdUser = true;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      user = await User.findOne({ email }).exec();
      if (!user || !user.isActive) throw AppError.conflict("An account with this email already exists", "EMAIL_TAKEN");
      user.emailVerified = true;
      await user.save();
    }
  }

  try {
    await AuthIdentity.create({
      userId: user._id,
      provider,
      providerUserId,
      emailAtLogin: email,
    });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    const racedIdentity = await AuthIdentity.findOne({ provider, providerUserId }).exec();
    if (!racedIdentity) throw error;
    if (racedIdentity.userId.toString() !== user._id.toString()) {
      if (createdUser) {
        const identityCount = await AuthIdentity.countDocuments({ userId: user._id });
        if (identityCount === 0) await User.deleteOne({ _id: user._id });
      }
      throw AppError.conflict("This social identity is already linked to another account", "SOCIAL_IDENTITY_ALREADY_LINKED");
    }
  }

  logger.info("social_auth_success", { provider, userId: user._id.toString(), role: user.role });
  return {
    user: toPublicUser(user),
    accessToken: createAccessToken(user),
    tokenType: "Bearer" as const,
    expiresIn: `${env.JWT_ACCESS_EXPIRES_MINUTES}m`,
    refreshToken: (await createRefreshSession(user._id.toString())).token,
  };
}
