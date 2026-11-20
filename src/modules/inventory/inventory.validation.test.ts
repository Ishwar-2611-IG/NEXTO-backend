import assert from "node:assert/strict";
import test from "node:test";
import {
  adjustInventorySchema,
  inventoryLedgerQuerySchema,
  inventoryListSchema,
  updateInventoryThresholdSchema,
} from "./inventory.validation.js";

const productId = "65b000000000000000000001";

test("inventory list filters default to the first page and all stock levels", () => {
  assert.deepEqual(inventoryListSchema.parse({}), {
    page: 1,
    limit: 25,
    stock: "all",
  });
});

test("stock adjustments reject zero changes and require a reason", () => {
  assert.equal(
    adjustInventorySchema.safeParse({
      productId,
      sku: "nexto-001",
      delta: 0,
      reason: "Correction",
    }).success,
    false,
  );
  assert.equal(
    adjustInventorySchema.parse({
      productId,
      sku: " nexto-001 ",
      delta: 2,
      reason: "Stock received",
    }).sku,
    "NEXTO-001",
  );
});

test("ledger filters normalize SKUs and threshold allows zero", () => {
  assert.equal(
    inventoryLedgerQuerySchema.parse({ sku: "nexto-001" }).sku,
    "NEXTO-001",
  );
  assert.equal(
    updateInventoryThresholdSchema.parse({
      productId,
      sku: "NEXTO-001",
      lowStockThreshold: 0,
    }).lowStockThreshold,
    0,
  );
});
