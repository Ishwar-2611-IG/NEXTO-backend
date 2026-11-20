import assert from "node:assert/strict";
import test from "node:test";
import { createCouponSchema, updateCouponSchema } from "./coupon.validation.js";

const validCoupon = {
  code: "WELCOME10",
  discountType: "percentage" as const,
  discountValue: 10,
  startsAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2027-01-01T00:00:00.000Z",
};

test("coupon creation accepts valid input and applies defaults", () => {
  const result = createCouponSchema.parse(validCoupon);
  assert.equal(result.code, "WELCOME10");
  assert.equal(result.description, "");
  assert.equal(result.minSubtotal, 0);
  assert.equal(result.perUserLimit, 1);
  assert.equal(result.isActive, true);
});

test("coupon creation rejects expiry before start", () => {
  const result = createCouponSchema.safeParse({
    ...validCoupon,
    startsAt: "2027-01-01T00:00:00.000Z",
    expiresAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(result.success, false);
});

test("coupon creation rejects percentage discounts above 100", () => {
  const result = createCouponSchema.safeParse({ ...validCoupon, discountValue: 101 });
  assert.equal(result.success, false);
});

test("coupon update accepts a partial patch without applying create defaults", () => {
  const result = updateCouponSchema.parse({ description: "Updated offer" });
  assert.deepEqual(result, { description: "Updated offer" });
});

test("coupon update rejects an empty patch", () => {
  assert.equal(updateCouponSchema.safeParse({}).success, false);
});

test("coupon update rejects percentage discounts above 100", () => {
  assert.equal(updateCouponSchema.safeParse({ discountType: "percentage", discountValue: 101 }).success, false);
});

test("coupon update validates date order when both dates are supplied", () => {
  assert.equal(updateCouponSchema.safeParse({
    startsAt: "2027-01-01T00:00:00.000Z",
    expiresAt: "2026-01-01T00:00:00.000Z",
  }).success, false);
});
