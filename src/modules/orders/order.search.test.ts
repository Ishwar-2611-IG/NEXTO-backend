import assert from "node:assert/strict";
import test from "node:test";
import { User } from "../users/user.model.js";
import { Order } from "./order.model.js";
import { getAllOrders } from "./order.service.js";

// Run the real query builder, but never connect to a database.
test("admin order searches treat regex metacharacters as literal text", async () => {
  const findUsers = User.find;
  const findOrders = Order.find;
  const countOrders = Order.countDocuments;
  const search = "(a+)+$.*[";
  const pattern = (value: unknown) => {
    assert.ok(value instanceof RegExp);
    assert.equal(value.test(search), true);
    assert.equal(value.test("aaaaaaaa unrelated"), false);
  };
  User.find = ((filter: { $or: Array<{ name?: RegExp; email?: RegExp }> }) => {
    pattern(filter.$or[0]?.name);
    pattern(filter.$or[1]?.email);
    return { distinct: () => ({ exec: async () => [] }) };
  }) as unknown as typeof User.find;
  const query = { populate: () => query, sort: () => query, skip: () => query, limit: () => query, exec: async () => [] };
  Order.find = ((filter: { $or: Array<Record<string, unknown>> }) => {
    for (const condition of filter.$or) for (const value of Object.values(condition)) pattern(value);
    return query;
  }) as unknown as typeof Order.find;
  Order.countDocuments = (() => ({ exec: async () => 0 })) as unknown as typeof Order.countDocuments;
  try { assert.equal((await getAllOrders({ page: 1, limit: 20, search })).pagination.total, 0); }
  finally { User.find = findUsers; Order.find = findOrders; Order.countDocuments = countOrders; }
});
