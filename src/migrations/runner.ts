import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { Payment } from "../modules/payments/payment.model.js";
import { Order } from "../modules/orders/order.model.js";
import { JobLease } from "../jobs/jobLease.model.js";
import { User } from "../modules/users/user.model.js";
import { AuthIdentity } from "../modules/users/authIdentity.model.js";
import { GoogleAuthChallenge } from "../modules/users/googleAuthChallenge.model.js";
import { ensureAdditiveIndex } from "../config/additiveIndexes.js";
import { logger } from "../common/logger.js";

/** Additive, idempotent migrations. Never drops collections or indexes. */
const migrations: Array<{ id: string; run: () => Promise<void> }> = [
  { id: "2026-12-29-google-auth-challenges", run: async () => {
    await GoogleAuthChallenge.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "google_auth_challenge_expiry" });
  } },
  { id: "2026-11-02-social-auth-identities", run: async () => {
    await User.updateMany({ emailVerified: { $exists: false } }, { $set: { emailVerified: false } }).exec();
    await ensureAdditiveIndex(AuthIdentity.collection,
      { provider: 1, providerUserId: 1 },
      { unique: true, name: "uniq_auth_identity_provider_subject" },
    );
    await ensureAdditiveIndex(AuthIdentity.collection, { userId: 1, provider: 1 }, { name: "auth_identity_user_provider" });
  } },
  { id: "2026-10-25-payment-refunded-amount", run: async () => {
    await Payment.updateMany({ refundedAmount: { $exists: false } }, { $set: { refundedAmount: 0 } }).exec();
    await Payment.collection.createIndex({ orderId: 1, status: 1 }, { name: "payment_order_status_lookup" });
    await Order.updateMany({ paymentMethod: "cod", codCollectionStatus: { $exists: false } }, { $set: { codCollectionStatus: "pending" } }).exec();
    await Order.updateMany({ paymentMethod: "razorpay", codCollectionStatus: { $exists: false } }, { $set: { codCollectionStatus: "not_applicable" } }).exec();
    await ensureAdditiveIndex(JobLease.collection, { name: 1 }, { unique: true, name: "uniq_job_lease_name" });
  } },
];

async function main() {
  await connectDatabase();
  const collection = (await import("mongoose")).default.connection.collection("schema_migrations");
  try {
    for (const migration of migrations) {
      const done = await collection.findOne({ _id: migration.id } as never);
      if (done) continue;
      await migration.run();
      await collection.insertOne({ _id: migration.id, appliedAt: new Date() } as never);
      logger.info("migration_applied", { migration: migration.id });
    }
  } finally { await disconnectDatabase(); }
}
main().catch((error: unknown) => { logger.error("migration_failed", { message: error instanceof Error ? error.message : "unknown" }); process.exitCode = 1; });
