import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateShippingFee,
  FREE_SHIPPING_THRESHOLD_PAISE,
  STANDARD_SHIPPING_FEE_PAISE,
} from "./shipping.js";

test("shipping is free at or above the threshold", () => {
  assert.equal(calculateShippingFee(FREE_SHIPPING_THRESHOLD_PAISE), 0);
  assert.equal(calculateShippingFee(FREE_SHIPPING_THRESHOLD_PAISE + 1), 0);
});

test("shipping charges a flat fee below the threshold", () => {
  assert.equal(
    calculateShippingFee(FREE_SHIPPING_THRESHOLD_PAISE - 1),
    STANDARD_SHIPPING_FEE_PAISE,
  );
});

test("empty or invalid carts do not pay shipping", () => {
  assert.equal(calculateShippingFee(0), 0);
  assert.equal(calculateShippingFee(Number.NaN), 0);
});
