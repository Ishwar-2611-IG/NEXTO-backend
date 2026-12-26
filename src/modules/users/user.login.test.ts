import assert from "node:assert/strict";
import { describe, it } from "node:test";
import bcrypt from "bcrypt";
import { User } from "./user.model.js";
import { RefreshSession } from "./refreshSession.model.js";
import { loginUser } from "./user.service.js";

const email = "demo@example.invalid";
const password = "unit-test-only-password";

async function withMockUser(role: "admin" | "customer", passwordHash: string | undefined, isActive: boolean, run: (readSessions: () => number) => Promise<void>) {
  const user = User.hydrate({ _id: "507f1f77bcf86cd799439011", email, name: "Demo account", role, isActive, passwordHash, tokenVersion: 0 });
  const originalFindOne = User.findOne;
  const originalCreate = RefreshSession.create;
  let sessions = 0;
  User.findOne = ((filter: { email: string }) => {
    assert.equal(filter.email, email);
    return { select: async () => user };
  }) as unknown as typeof User.findOne;
  RefreshSession.create = (async () => { sessions += 1; return {}; }) as unknown as typeof RefreshSession.create;
  try { await run(() => sessions); }
  finally { User.findOne = originalFindOne; RefreshSession.create = originalCreate; }
}

const invalidCredentials = (error: unknown) => (error as { code?: string }).code === "INVALID_CREDENTIALS";

describe("password login", () => {
  it("never accepts a dummy password on a social-only account", async () => {
    await withMockUser("customer", undefined, true, async (readSessions) => {
      await assert.rejects(loginUser({ email, password: "not-a-real-password" }), invalidCredentials);
      assert.equal(readSessions(), 0);
    });
  });

  it("requires valid database credentials and preserves the database role", async () => {
    const hash = await bcrypt.hash(password, 4);
    await withMockUser("admin", hash, true, async (readSessions) => {
      await assert.rejects(loginUser({ email, password: "incorrect" }), invalidCredentials);
      assert.equal(readSessions(), 0);
      const result = await loginUser({ email: " DEMO@EXAMPLE.INVALID ", password });
      assert.equal(result.user.role, "admin");
      assert.equal(result.user.email, email);
      assert.ok(result.accessToken);
      assert.equal(readSessions(), 1);
    });
    await withMockUser("customer", hash, true, async () => {
      const result = await loginUser({ email, password });
      assert.equal(result.user.role, "customer");
    });
    await withMockUser("admin", hash, false, async (readSessions) => {
      await assert.rejects(loginUser({ email, password }), invalidCredentials);
      assert.equal(readSessions(), 0);
    });
  });
});
