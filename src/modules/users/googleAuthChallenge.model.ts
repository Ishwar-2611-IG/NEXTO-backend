import { Schema, model } from "mongoose";

// A nonce is single-use across all API replicas; the TTL index removes abandoned challenges.
const schema = new Schema({
  _id: { type: String, required: true },
  origin: { type: String, required: true },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "google_auth_challenge_expiry" });
export const GoogleAuthChallenge = model("GoogleAuthChallenge", schema);
