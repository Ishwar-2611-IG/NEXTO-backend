import assert from "node:assert/strict";
import test from "node:test";
import { ensureAdditiveIndex } from "./additiveIndexes.js";

type Collection = Parameters<typeof ensureAdditiveIndex>[0];
const keys = { userId: 1, provider: 1 } as const;
const options = { name: "auth_identity_user_provider" };
function fake(initial: Record<string, unknown>[], createError?: Error) {
  let indexes = [...initial]; let calls = 0;
  const collection = {
    indexes: async () => indexes,
    createIndex: async (key: unknown, opts: Record<string, unknown>) => {
      calls++;
      if (createError) throw createError;
      indexes = [...indexes, { key, ...opts }];
      return opts.name;
    },
  } as unknown as Collection;
  return { collection, calls: () => calls };
}

test("equivalent legacy names are reused and repeated calls are idempotent", async () => {
  const db = fake([{key:keys,name:"userId_1_provider_1"}]);
  await ensureAdditiveIndex(db.collection, keys, options);
  await ensureAdditiveIndex(db.collection, keys, options);
  assert.equal(db.calls(),0);
});
test("missing indexes are added once", async () => {
  const db = fake([]);
  await ensureAdditiveIndex(db.collection, keys, options);
  await ensureAdditiveIndex(db.collection, keys, options);
  assert.equal(db.calls(),1);
});
test("unique lease indexes cannot be replaced by non-unique or partial ones", async () => {
  for (const existing of [{key:{name:1}},{key:{name:1},unique:true,partialFilterExpression:{name:{$exists:true}}},{key:{name:1},unique:true,sparse:true},{key:{name:1},unique:true,hidden:true}]) {
    const error = Object.assign(new Error("conflicting index"),{code:85});
    const db = fake([existing],error);
    await assert.rejects(ensureAdditiveIndex(db.collection,{name:1},{name:"uniq_job_lease_name",unique:true}),error);
    assert.equal(db.calls(),1);
  }
});
test("compound key order and TTL are not interchangeable", async () => {
  const db = fake([{key:{provider:1,userId:1}},{key:keys,expireAfterSeconds:10}]);
  await ensureAdditiveIndex(db.collection,keys,options);
  assert.equal(db.calls(),1);
});
test("canonical lease alias remains unique and is safely reused", async () => {
  const db = fake([{key:{name:1},name:"uniq_job_lease_name",unique:true}]);
  await ensureAdditiveIndex(db.collection,{name:1},{unique:true});
  assert.equal(db.calls(),0);
});
