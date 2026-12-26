import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createJobLeaseStore, JobLease } from "./jobLease.model.js";
import { runWithRenewingLease, type JobLeaseOperations, type LeaseEvent } from "./jobLeaseRunner.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function fixture(storeOverrides: Partial<JobLeaseOperations> = {}) {
  const events: LeaseEvent[] = [];
  const releases: string[] = [];
  let time = 0;
  let nextTick: (() => void) | undefined;
  let schedules = 0;
  const store: JobLeaseOperations = {
    acquire: async () => true,
    renew: async () => true,
    release: async (owner) => { releases.push(owner); },
    ...storeOverrides,
  };
  return {
    store, events, releases,
    options: {
      leaseMs: 300,
      heartbeatMs: 30,
      now: () => time,
      onEvent: (event: LeaseEvent) => { events.push(event); },
      schedule(tick: () => void) {
        schedules += 1;
        nextTick = tick;
        return () => { nextTick = undefined; };
      },
    },
    tick(ms: number) { time += ms; nextTick?.(); },
    get schedules() { return schedules; },
    get scheduled() { return Boolean(nextTick); },
  };
}

describe("renewing worker lease", () => {
  it("does not run or release when another worker owns the lease", async () => {
    const f = fixture({ acquire: async () => false });
    const result = await runWithRenewingLease(f.store, "run-a", async () => assert.fail("task must not start"), f.options);
    assert.equal(result, undefined);
    assert.equal(f.schedules, 0);
    assert.deepEqual(f.releases, []);
  });

  it("renews long scans without overlapping renewal operations", async () => {
    const work = deferred<number>();
    const firstRenewal = deferred<boolean>();
    const renewalOwners: string[] = [];
    const f = fixture({
      renew: (owner) => {
        renewalOwners.push(owner);
        return renewalOwners.length === 1 ? firstRenewal.promise : Promise.resolve(true);
      },
    });
    const running = runWithRenewingLease(f.store, "run-b", () => work.promise, f.options);
    await flush();

    f.tick(30);
    f.tick(30);
    assert.deepEqual(renewalOwners, ["run-b"]);
    firstRenewal.resolve(true);
    await flush();

    // Beyond the initial lease duration, the first successful renewal
    // still authorizes a heartbeat; completion must clean up once.
    f.tick(245);
    assert.deepEqual(renewalOwners, ["run-b", "run-b"]);
    work.resolve(7);
    assert.equal(await running, 7);
    assert.equal(f.scheduled, false);
    assert.deepEqual(f.releases, ["run-b"]);
    await flush();
    f.tick(30);
    assert.deepEqual(renewalOwners, ["run-b", "run-b"]);
  });

  it("retries transient renewal errors only on later scheduled heartbeats", async () => {
    const work = deferred<number>();
    let attempts = 0;
    const f = fixture({
      renew: async () => {
        if (++attempts === 1) throw new Error("temporarily disconnected");
        return true;
      },
    });
    const running = runWithRenewingLease(f.store, "run-c", () => work.promise, f.options);
    await flush();

    f.tick(30);
    await flush();
    assert.equal(attempts, 1);
    assert.deepEqual(f.events, ["renewal_failed"]);

    f.tick(30);
    await flush();
    assert.equal(attempts, 2);
    assert.equal(f.scheduled, true);
    work.resolve(1);
    await running;
  });

  it("stops heartbeats once conditional renewal reports ownership lost", async () => {
    const work = deferred<number>();
    let attempts = 0;
    const f = fixture({ renew: async () => { attempts += 1; return false; } });
    const running = runWithRenewingLease(f.store, "run-d", () => work.promise, f.options);
    await flush();
    f.tick(30);
    await flush();
    assert.deepEqual(f.events, ["ownership_lost"]);
    assert.equal(f.scheduled, false);
    f.tick(30);
    assert.equal(attempts, 1);
    work.resolve(2);
    await running;
    assert.deepEqual(f.releases, ["run-d"]);
  });

  it("reports an expired lease and releases without awaiting a stuck heartbeat", async () => {
    const work = deferred<number>();
    const stuck = deferred<boolean>();
    const f = fixture({ renew: () => stuck.promise });
    const running = runWithRenewingLease(f.store, "run-e", () => work.promise, f.options);
    await flush();
    f.tick(30);
    f.tick(270);
    assert.deepEqual(f.events, ["ownership_lost"]);
    assert.equal(f.scheduled, false);

    work.resolve(3);
    assert.equal(await running, 3);
    assert.deepEqual(f.releases, ["run-e"]);
    stuck.resolve(true);
    await flush();
    assert.deepEqual(f.events, ["ownership_lost"]);
  });

  it("does not begin a task when acquisition responds after the lease deadline", async () => {
    const acquisition = deferred<boolean>();
    const f = fixture({ acquire: () => acquisition.promise });
    const running = runWithRenewingLease(f.store, "run-f", async () => assert.fail("expired acquisition"), f.options);
    f.tick(301);
    acquisition.resolve(true);
    assert.equal(await running, undefined);
    assert.equal(f.schedules, 0);
    assert.deepEqual(f.events, ["ownership_lost"]);
    assert.deepEqual(f.releases, ["run-f"]);
  });

  it("preserves the task failure and reports release failure", async () => {
    const f = fixture({ release: async () => { throw new Error("release failed"); } });
    await assert.rejects(runWithRenewingLease(f.store, "run-g", async () => { throw new Error("scan failed"); }, f.options), /scan failed/);
    assert.deepEqual(f.events, ["release_failed"]);
    assert.equal(f.scheduled, false);
  });
});

describe("MongoDB job lease store (mocked queries; no database access)", () => {
  it("treats a unique index collision as an unavailable lease", async () => {
    const original = JobLease.findOneAndUpdate;
    JobLease.findOneAndUpdate = ((filter: unknown, update: unknown, options: { upsert?: boolean; writeConcern?: { w?: string } }) => {
      assert.deepEqual(filter, { name: "test-worker", $or: [{ leaseUntil: { $lte: (filter as { $or: [{ leaseUntil: { $lte: Date } }] }).$or[0].leaseUntil.$lte } }, { ownerId: "owner" }] });
      assert.ok(update);
      assert.equal(options.upsert, true);
      assert.equal(options.writeConcern?.w, "majority");
      return { exec: async () => { throw { code: 11000 }; } };
    }) as unknown as typeof JobLease.findOneAndUpdate;
    try {
      assert.equal(await createJobLeaseStore("test-worker", 300).acquire("owner"), false);
    } finally {
      JobLease.findOneAndUpdate = original;
    }
  });

  it("renews only the current unexpired owner, without upsert; releases only the exact owner", async () => {
    const originalUpdate = JobLease.updateOne;
    const originalDelete = JobLease.deleteOne;
    let matchedCount = 1;
    const calls: string[] = [];

    JobLease.updateOne = ((filter: { name: string; ownerId: string; leaseUntil: { $gt: Date } }, update: { $set: { leaseUntil: Date } }, options: { upsert?: boolean; writeConcern?: { w?: string } }) => {
      assert.equal(filter.name, "test-worker");
      assert.equal(filter.ownerId, "owner");
      assert.ok(filter.leaseUntil.$gt instanceof Date);
      assert.equal(update.$set.leaseUntil.getTime() - filter.leaseUntil.$gt.getTime(), 300);
      assert.equal(options.upsert, false);
      assert.equal(options.writeConcern?.w, "majority");
      calls.push("renew");
      return { exec: async () => ({ matchedCount }) };
    }) as unknown as typeof JobLease.updateOne;
    JobLease.deleteOne = ((filter: unknown) => {
      assert.deepEqual(filter, { name: "test-worker", ownerId: "owner" });
      calls.push("release");
      return { exec: async () => ({ deletedCount: 1 }) };
    }) as unknown as typeof JobLease.deleteOne;

    try {
      const store = createJobLeaseStore("test-worker", 300);
      assert.equal(await store.renew("owner"), true);
      matchedCount = 0;
      assert.equal(await store.renew("owner"), false);
      await store.release("owner");
      assert.deepEqual(calls, ["renew", "renew", "release"]);
    } finally {
      JobLease.updateOne = originalUpdate;
      JobLease.deleteOne = originalDelete;
    }
  });
});
