import assert from "node:assert/strict";
import test from "node:test";
import { appleAuthSchema, googleAuthSchema } from "./user.validation.js";
import { hasVerifiedProviderEmail } from "./socialAuth.service.js";

test("Google auth accepts only an ID token", () => {
  assert.equal(googleAuthSchema.safeParse({ idToken: "x".repeat(40) }).success, true);
  assert.equal(googleAuthSchema.safeParse({ idToken: "x".repeat(40), role: "admin" }).success, false);
});

test("Apple auth accepts private relay emails and optional first-login name", () => {
  const parsed = appleAuthSchema.safeParse({
    identityToken: "x".repeat(40),
    authorizationCode: "authorization-code",
    user: { email: "member@privaterelay.appleid.com", name: { firstName: "NEXTO", lastName: "Member" } },
  });
  assert.equal(parsed.success, true);
});

test("provider email verification accepts true boolean and string claims only", () => {
  assert.equal(hasVerifiedProviderEmail(true), true);
  assert.equal(hasVerifiedProviderEmail("true"), true);
  assert.equal(hasVerifiedProviderEmail(false), false);
  assert.equal(hasVerifiedProviderEmail("false"), false);
  assert.equal(hasVerifiedProviderEmail(undefined), false);
});
