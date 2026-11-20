import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shouldApplyPaymentFailure } from "./payment.service.js";

describe("shouldApplyPaymentFailure", () => {
  it("allows a failure to update a nonterminal payment", () => {
    assert.equal(shouldApplyPaymentFailure("authorized", "pending", "placed"), true);
  });

  it("does not downgrade a captured payment", () => {
    assert.equal(shouldApplyPaymentFailure("captured", "pending", "placed"), false);
  });

  it("preserves paid, refunded, and cancelled order states", () => {
    assert.equal(shouldApplyPaymentFailure("failed", "paid", "placed"), false);
    assert.equal(shouldApplyPaymentFailure("failed", "refunded", "placed"), false);
    assert.equal(shouldApplyPaymentFailure("failed", "pending", "cancelled"), false);
  });
});