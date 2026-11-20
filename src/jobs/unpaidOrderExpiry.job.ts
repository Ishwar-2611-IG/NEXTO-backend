
import { randomUUID } from "node:crypto";
import { expireUnpaidRazorpayOrders } from "../modules/orders/order.service.js";
import { JobLease } from "./jobLease.model.js";
import { logger } from "../common/logger.js";

const DEFAULT_INTERVAL_MS = 60_000;
const MIN_INTERVAL_MS = 10_000;

let expiryTimer: ReturnType<typeof setInterval> | undefined;
let activeRun: Promise<void> | undefined;
const workerId = randomUUID();
const LEASE_NAME = "unpaid-order-expiry";
const LEASE_MS = 5 * 60_000;

async function acquireLease(): Promise<boolean> {
  const now = new Date();
  try {
    const lease = await JobLease.findOneAndUpdate(
      { name: LEASE_NAME, $or: [{ leaseUntil: { $lte: now } }, { ownerId: workerId }] },
      { $set: { ownerId: workerId, leaseUntil: new Date(now.getTime() + LEASE_MS) } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    ).exec();
    return lease?.ownerId === workerId;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000) return false;
    throw error;
  }
}


/**
 * Processes unpaid Razorpay orders whose payment deadlines have passed.
 *
 * The order service is responsible for cancelling expired orders
 * and restoring inventory safely.
 */
function runExpiryCheck(): Promise<void> {
  if (activeRun) {
    return activeRun;
  }

  activeRun = (async () => {
    let acquired = false;
    try {
      acquired = await acquireLease();
      if (!acquired) return; // Another API replica owns this scheduled run.
      const expiredCount = await expireUnpaidRazorpayOrders();
      if (expiredCount > 0) logger.info("unpaid_orders_expired", { count: expiredCount, workerId });
    } catch (error: unknown) {
      logger.error("unpaid_order_expiry_failed", { workerId, message: error instanceof Error ? error.message : "unknown" });
    } finally {
      if (acquired) await JobLease.deleteOne({ name: LEASE_NAME, ownerId: workerId }).exec().catch((error: unknown) => logger.error("job_lease_release_failed", { workerId, message: error instanceof Error ? error.message : "unknown" }));
    }
  })().finally(() => { activeRun = undefined; });

  return activeRun;
}

/**
 * Starts the unpaid-order expiry job.
 *
 * @param intervalMs How often to check for expired orders.
 * Defaults to 60 seconds; minimum is 10 seconds.
 */
export function startUnpaidOrderExpiryJob(
  intervalMs = DEFAULT_INTERVAL_MS,
): void {
  if (expiryTimer) {
    return;
  }

  if (
    !Number.isSafeInteger(intervalMs) ||
    intervalMs < MIN_INTERVAL_MS
  ) {
    throw new Error(
      "Order expiry interval must be a safe integer of at least 10 seconds.",
    );
  }

  logger.info("unpaid_order_expiry_job_started", { intervalMs, workerId });

  // Check immediately when the job starts.
  void runExpiryCheck();

  // Continue checking at the configured interval.
  expiryTimer = setInterval(() => {
    void runExpiryCheck();
  }, intervalMs);

  // Allow Node.js to exit if this timer is the only active handle.
  expiryTimer.unref?.();
}

/**
 * Stops future scheduled checks.
 */
export async function stopUnpaidOrderExpiryJob(): Promise<void> {
  if (expiryTimer) {
    clearInterval(expiryTimer);
    expiryTimer = undefined;
    logger.info("unpaid_order_expiry_job_stopped", { workerId });
  }

  await activeRun;
}
