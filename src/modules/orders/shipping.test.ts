import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateShippingFee,
  calculateCheckoutShippingFee,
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

test("checkout applies the destination zone and keeps the existing rate for other destinations", () => {
  const zones = [{ countries: "India, Canada", flatRate: 500, freeShippingThreshold: true, freeShippingAmount: 5000 }];
  assert.equal(calculateCheckoutShippingFee(4999, " canada ", zones), 500);
  assert.equal(calculateCheckoutShippingFee(5000, "INDIA", zones), 0);
  assert.equal(calculateCheckoutShippingFee(1000, "Japan", zones), STANDARD_SHIPPING_FEE_PAISE);
  assert.equal(calculateCheckoutShippingFee(5000, "Canada", [{ ...zones[0]!, freeShippingThreshold: false }]), 500);
});
