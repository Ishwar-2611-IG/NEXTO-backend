import { Schema, model } from "mongoose";
import type { JobLeaseOperations } from "./jobLeaseRunner.js";

const jobLeaseSchema = new Schema({
  name: { type: String, required: true, unique: true },
  ownerId: { type: String, required: true },
  leaseUntil: { type: Date, required: true, index: true },
}, { timestamps: true, versionKey: false });
export const JobLease = model("JobLease", jobLeaseSchema);

const MAX_QUERY_TIME_MS = 5_000;
const writeConcern = { w: "majority" as const, wtimeoutMS: MAX_QUERY_TIME_MS };

export function createJobLeaseStore(name: string, leaseMs: number): JobLeaseOperations {
  return {
    async acquire(ownerId) {
      const now = new Date();
      try {
        const lease = await JobLease.findOneAndUpdate(
          { name, $or: [{ leaseUntil: { $lte: now } }, { ownerId }] },
          { $set: { ownerId, leaseUntil: new Date(now.getTime() + leaseMs) } },
          { new: true, upsert: true, setDefaultsOnInsert: true, maxTimeMS: MAX_QUERY_TIME_MS, writeConcern },
        ).exec();
        return lease?.ownerId === ownerId;
      } catch (error: unknown) {
        // The unique name index makes a concurrent upsert collide instead of
        // inserting a second live lease.
        if (typeof error === "object" && error !== null && "code" in error &&
            (error as { code?: unknown }).code === 11000) return false;
        throw error;
      }
    },
    async renew(ownerId) {
      const now = new Date();
      const result = await JobLease.updateOne(
        // Never reacquire with a heartbeat, even if the same owner still
        // appears on a record whose lease deadline already passed.
        { name, ownerId, leaseUntil: { $gt: now } },
        { $set: { leaseUntil: new Date(now.getTime() + leaseMs) } },
        { upsert: false, maxTimeMS: MAX_QUERY_TIME_MS, writeConcern },
      ).exec();
      return result.matchedCount === 1;
    },
    async release(ownerId) {
      await JobLease.deleteOne({ name, ownerId }, { maxTimeMS: MAX_QUERY_TIME_MS, writeConcern }).exec();
    },
  };
}
