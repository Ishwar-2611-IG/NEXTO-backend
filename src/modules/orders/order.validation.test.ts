import assert from "node:assert/strict";
import test from "node:test";
import {
  adminOrderListSchema,
  updateOrderStatusSchema,
  updateOrderTrackingSchema,
} from "./order.validation.js";

test("admin order filters apply pagination defaults and preserve search filters", () => {
  const result = adminOrderListSchema.parse({
    search: "customer@example.com",
    paymentStatus: "paid",
    createdFrom: "2026-03-01",
    createdTo: "2026-03-05",
  });
  assert.equal(result.page, 1);
  assert.equal(result.limit, 20);
  assert.equal(result.paymentStatus, "paid");
});

test("admin order filters reject an inverted date range", () => {
  assert.equal(
    adminOrderListSchema.safeParse({
      createdFrom: "2026-03-06",
      createdTo: "2026-03-05",
    }).success,
    false,
  );
});

test("cancellation requires a reason while normal status changes remain valid", () => {
  assert.equal(updateOrderStatusSchema.safeParse({ status: "cancelled" }).success, false);
  assert.equal(
    updateOrderStatusSchema.safeParse({
      status: "cancelled",
      cancellationReason: "Customer requested cancellation",
    }).success,
    true,
  );
  assert.equal(updateOrderStatusSchema.safeParse({ status: "processing" }).success, true);
});

test("tracking updates require both carrier and tracking number", () => {
  assert.equal(
    updateOrderTrackingSchema.safeParse({ carrier: "Courier", trackingNumber: "TRACK-123" }).success,
    true,
  );
  assert.equal(updateOrderTrackingSchema.safeParse({ carrier: "Courier" }).success, false);
});
