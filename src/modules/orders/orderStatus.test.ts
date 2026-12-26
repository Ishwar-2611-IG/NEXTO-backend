import assert from "node:assert/strict";
import test from "node:test";
import { AppError } from "../../common/AppError.js";
import { assertOrderFulfillmentAllowed } from "./orderStatus.js";

test("unpaid and refunded Razorpay orders cannot advance fulfillment", () => {
  for (const paymentStatus of ["pending", "failed", "refunded"] as const) {
    for (const nextStatus of ["processing", "shipped", "delivered"] as const) {
      assert.throws(() => assertOrderFulfillmentAllowed("razorpay", paymentStatus, nextStatus),
        (error: unknown) => error instanceof AppError && error.code === "ORDER_PAYMENT_REQUIRED");
    }
  }
});

test("paid Razorpay and unpaid COD orders can advance fulfillment", () => {
  for (const nextStatus of ["processing", "shipped", "delivered"] as const) {
    assert.doesNotThrow(() => assertOrderFulfillmentAllowed("razorpay", "paid", nextStatus));
    assert.doesNotThrow(() => assertOrderFulfillmentAllowed("cod", "pending", nextStatus));
  }
});

test("unpaid online cancellation remains available to existing cancellation workflow", () => {
  assert.doesNotThrow(() => assertOrderFulfillmentAllowed("razorpay", "pending", "cancelled"));
});
