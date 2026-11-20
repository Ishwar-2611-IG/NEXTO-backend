import { Schema, model } from "mongoose";
const jobLeaseSchema = new Schema({
  name: { type: String, required: true, unique: true },
  ownerId: { type: String, required: true },
  leaseUntil: { type: Date, required: true, index: true },
}, { timestamps: true, versionKey: false });
export const JobLease = model("JobLease", jobLeaseSchema);
