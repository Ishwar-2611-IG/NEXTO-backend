import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { requirePermission } from "./permissions.js";

function runPermission(role: "customer" | "admin" | "support" | "inventory_manager", permission: string) {
  let forwarded: unknown;
  const middleware = requirePermission(permission);
  middleware({ auth: { userId: "user-1", role } } as never, {} as never, (error?: unknown) => { forwarded = error; });
  return forwarded;
}

describe("permission-based authorization", () => {
  it("allows an admin wildcard permission", () => assert.equal(runPermission("admin", "refunds.create"), undefined));
  it("allows inventory managers to adjust stock", () => assert.equal(runPermission("inventory_manager", "inventory.adjust"), undefined));
  it("does not allow support to issue refunds", () => assert.equal((runPermission("support", "refunds.create") as { statusCode?: number }).statusCode, 403));
  it("does not allow support to update payment issues without the update permission", () => assert.equal((runPermission("support", "payment_issues.update") as { statusCode?: number }).statusCode, 403));
  it("does not allow customers to adjust stock", () => assert.equal((runPermission("customer", "inventory.adjust") as { statusCode?: number }).statusCode, 403));
});
