import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { env } from "../../config/env.js";
import test from "node:test";
import { AuthIdentity } from "./authIdentity.model.js";
import { GoogleAuthChallenge } from "./googleAuthChallenge.model.js";
import { User } from "./user.model.js";
import { RefreshSession } from "./refreshSession.model.js";
import { assertGoogleCustomer, authenticateGoogle, authenticateGoogleClaims, authoritativeGoogleEmail, consumeGoogleChallenge, googleOrigin } from "./googleAuth.service.js";

const hasCode = (code: string) => (e: unknown) => (e as { code?: string }).code === code;
const origin = "https://nexto.example.invalid";
const claim = { sub: "test-google-subject", email: " Test@gmail.com ", email_verified: true };

test("Google AJAX sign-in requires exact allowlisted origin and CSRF header", () => {
  assert.equal(googleOrigin(origin, "1", [origin]), origin);
  for (const [o, c] of [[undefined, "1"], [origin + ".bad", "1"], [origin, undefined], [origin, "0"]]) {
    assert.throws(() => googleOrigin(o, c, [origin]), hasCode("CSRF_VALIDATION_FAILED"));
  }
});

test("Google authoritative mailbox policy rejects unverified or externally hosted email", () => {
  assert.equal(authoritativeGoogleEmail(claim), "test@gmail.com");
  assert.equal(authoritativeGoogleEmail({ ...claim, email: "person@corp.example", hd: "corp.example" }), "person@corp.example");
  assert.throws(() => authoritativeGoogleEmail({ ...claim, email_verified: false }), hasCode("SOCIAL_EMAIL_NOT_VERIFIED"));
  assert.throws(() => authoritativeGoogleEmail({ ...claim, email: "other@example.invalid" }), hasCode("SOCIAL_EMAIL_NOT_VERIFIED"));
});

test("Google authentication cannot enter staff or inactive accounts", () => {
  assert.doesNotThrow(() => assertGoogleCustomer({ role: "customer", isActive: true }));
  for (const user of [null, { role: "admin", isActive: true }, { role: "support", isActive: true }, { role: "inventory_manager", isActive: true }, { role: "customer", isActive: false }, { role: "customer", isActive: true, mustChangePassword: true }]) {
    assert.throws(() => assertGoogleCustomer(user), hasCode("ACCOUNT_UNAVAILABLE"));
  }
});

test("nonce storage consumes only the first valid request, scoped to origin and time", async () => {
  const nonce = "A".repeat(43);
  const original = GoogleAuthChallenge.findOneAndDelete;
  let remaining = true;
  GoogleAuthChallenge.findOneAndDelete = ((filter: { _id: string; origin: string; expiresAt: { $gt: Date } }) => ({
    exec: async () => {
      assert.equal(filter._id, createHash("sha256").update(nonce).digest("hex"));
      assert.ok(filter.expiresAt.$gt instanceof Date);
      if (filter.origin !== origin || !remaining) return null;
      remaining = false;
      return {};
    },
  })) as unknown as typeof GoogleAuthChallenge.findOneAndDelete;
  try {
    await assert.rejects(consumeGoogleChallenge(undefined, origin), hasCode("SOCIAL_CHALLENGE_INVALID"));
    await assert.rejects(consumeGoogleChallenge(nonce, "https://different.example.invalid"), hasCode("SOCIAL_CHALLENGE_INVALID"));
    await consumeGoogleChallenge(nonce, origin);
    await assert.rejects(consumeGoogleChallenge(nonce, origin), hasCode("SOCIAL_CHALLENGE_INVALID"));
  } finally { GoogleAuthChallenge.findOneAndDelete = original; }
});

test("existing email without a linked Google subject never grants account access", async () => {
  const originalIdentity = AuthIdentity.findOne;
  const originalUser = User.findOne;
  const originalSession = RefreshSession.create;
  AuthIdentity.findOne = (() => ({ exec: async () => null })) as unknown as typeof AuthIdentity.findOne;
  User.findOne = (() => ({ exec: async () => ({ role: "admin", isActive: true }) })) as unknown as typeof User.findOne;
  RefreshSession.create = (async () => { assert.fail("No refresh session must be created"); }) as unknown as typeof RefreshSession.create;
  try {
    await assert.rejects(authenticateGoogleClaims(claim), hasCode("SOCIAL_ACCOUNT_EXISTS"));
  } finally { AuthIdentity.findOne = originalIdentity; User.findOne = originalUser; RefreshSession.create = originalSession; }
});

test("returning Google subject grants only its active customer session", async () => {
  const originalIdentity = AuthIdentity.findOne;
  const originalUser = User.findById;
  const originalSession = RefreshSession.create;
  const id = "507f1f77bcf86cd799439011";
  let role: "customer" | "admin" = "customer";
  let sessions = 0;
  AuthIdentity.findOne = ((filter: Record<string, unknown>) => {
    assert.equal(filter.provider, "google"); assert.equal(filter.providerUserId, claim.sub);
    return { exec: async () => ({ userId: id }) };
  }) as unknown as typeof AuthIdentity.findOne;
  User.findById = (() => ({ exec: async () => User.hydrate({ _id: id, email: "test@gmail.com", name: "Google test", role, isActive: true, tokenVersion: 0 }) })) as unknown as typeof User.findById;
  RefreshSession.create = (async () => { sessions += 1; return {}; }) as unknown as typeof RefreshSession.create;
  try {
    const auth = await authenticateGoogleClaims(claim);
    assert.equal(auth.user.role, "customer");
    assert.ok(auth.accessToken);
    assert.ok(auth.refreshToken);
    assert.equal(sessions, 1);
    role = "admin";
    await assert.rejects(authenticateGoogleClaims(claim), hasCode("ACCOUNT_UNAVAILABLE"));
    assert.equal(sessions, 1);
  } finally { AuthIdentity.findOne = originalIdentity; User.findById = originalUser; RefreshSession.create = originalSession; }
});

test("new Google signup persists a customer and identity in the same transaction", async () => {
  const originals = { identity: AuthIdentity.findOne, user: User.findOne, tx: User.db.transaction, createUser: User.create, createIdentity: AuthIdentity.create, refresh: RefreshSession.create };
  const session = { test: "synthetic-session" };
  const userId = "507f1f77bcf86cd799439011";
  let transaction = false;
  let linked = false;
  let duplicate = false;
  let sessions = 0;
  AuthIdentity.findOne = (() => ({ exec: async () => null })) as unknown as typeof AuthIdentity.findOne;
  User.findOne = (() => ({ exec: async () => null })) as unknown as typeof User.findOne;
  User.db.transaction = (async (fn: (session: unknown) => Promise<unknown>) => { transaction = true; return fn(session); }) as unknown as typeof User.db.transaction;
  User.create = (async (items: Array<Record<string, unknown>>, options: { session: unknown }) => {
    assert.equal(transaction, true); assert.equal(options.session, session);
    assert.equal(items[0]?.role, "customer"); assert.equal(items[0]?.emailVerified, true); assert.equal(items[0]?.passwordHash, undefined);
    if (duplicate) throw { code: 11000 };
    return [User.hydrate({ ...items[0], _id: userId, tokenVersion: 0 })];
  }) as unknown as typeof User.create;
  AuthIdentity.create = (async (items: Array<Record<string, unknown>>, options: { session: unknown }) => {
    assert.equal(transaction, true); assert.equal(options.session, session);
    assert.equal(items[0]?.providerUserId, claim.sub); assert.equal(items[0]?.provider, "google");
    assert.equal(String(items[0]?.userId), userId); linked = true;
    return [{}];
  }) as unknown as typeof AuthIdentity.create;
  RefreshSession.create = (async () => { sessions += 1; assert.equal(linked, true); return {}; }) as unknown as typeof RefreshSession.create;
  try {
    const auth = await authenticateGoogleClaims({ ...claim, name: "Test Google Customer" });
    assert.equal(auth.user.role, "customer"); assert.equal(auth.user.email, "test@gmail.com");
    assert.equal(sessions, 1);
    duplicate = true;
    await assert.rejects(authenticateGoogleClaims(claim), hasCode("SOCIAL_ACCOUNT_EXISTS"));
    assert.equal(sessions, 1);
  } finally {
    AuthIdentity.findOne = originals.identity; User.findOne = originals.user; User.db.transaction = originals.tx;
    User.create = originals.createUser; AuthIdentity.create = originals.createIdentity; RefreshSession.create = originals.refresh;
  }
});

test("Google SDK verification failure returns a generic unauthorized error, with the exact configured audience", async () => {
  const original = OAuth2Client.prototype.verifyIdToken;
  const priorId = env.GOOGLE_CLIENT_ID;
  env.GOOGLE_CLIENT_ID = "demo-client.apps.googleusercontent.com";
  OAuth2Client.prototype.verifyIdToken = (async (options: { audience: string; idToken: string }) => {
    assert.equal(options.audience, env.GOOGLE_CLIENT_ID);
    assert.equal(options.idToken, "invalid-id-token");
    throw new Error("Invalid signature: private diagnostic");
  }) as unknown as typeof OAuth2Client.prototype.verifyIdToken;
  try {
    await assert.rejects(authenticateGoogle("invalid-id-token", origin), (e: unknown) => {
      assert.equal((e as { code?: string }).code, "SOCIAL_TOKEN_INVALID");
      assert.doesNotMatch((e as Error).message, /private diagnostic/);
      return true;
    });
  } finally { OAuth2Client.prototype.verifyIdToken = original; env.GOOGLE_CLIENT_ID = priorId; }
});
