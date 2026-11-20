import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { productListQuerySchema } from "./product.validation.js";

describe("product list query validation", () => {
  it("applies bounded pagination defaults", () => {
    assert.deepEqual(productListQuerySchema.parse({}), { page: 1, limit: 12 });
  });
  it("rejects unknown sort keys and query parameters", () => {
    assert.equal(productListQuerySchema.safeParse({ sortBy: "random" }).success, false);
    assert.equal(productListQuerySchema.safeParse({ $where: "sleep(1000)" }).success, false);
  });
  it("rejects inverted price ranges", () => {
    assert.equal(productListQuerySchema.safeParse({ minPrice: "1000", maxPrice: "100" }).success, false);
  });
  it("parses an explicit new-arrival filter without treating false as true", () => {
    assert.equal(productListQuerySchema.parse({ newArrival: "true" }).newArrival, true);
    assert.equal(productListQuerySchema.parse({ newArrival: "false" }).newArrival, false);
    assert.equal(productListQuerySchema.safeParse({ newArrival: "yes" }).success, false);
  });
});
