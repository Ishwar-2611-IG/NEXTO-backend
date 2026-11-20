import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getEffectivePrice } from "./product.service.js";

describe("scheduled product pricing", () => {
  const now = new Date("2026-10-24T12:00:00.000Z");
  it("uses the base price when no sale is configured", () => {
    assert.equal(getEffectivePrice({ price: 10000 }, now), 10000);
  });
  it("uses the sale price inside the active window", () => {
    assert.equal(getEffectivePrice({ price: 10000, salePricePaise: 7500, saleStartsAt: new Date("2026-10-24T11:00:00.000Z"), saleEndsAt: new Date("2026-10-24T13:00:00.000Z") }, now), 7500);
  });
  it("does not activate a future or expired sale", () => {
    assert.equal(getEffectivePrice({ price: 10000, salePricePaise: 7500, saleStartsAt: new Date("2026-10-25T00:00:00.000Z") }, now), 10000);
    assert.equal(getEffectivePrice({ price: 10000, salePricePaise: 7500, saleEndsAt: new Date("2026-10-23T00:00:00.000Z") }, now), 10000);
  });
  it("never allows a configured sale to exceed the base price", () => {
    assert.equal(getEffectivePrice({ price: 10000, salePricePaise: 11000 }, now), 10000);
  });
});
