import { randomUUID } from "node:crypto";
import { expireUnpaidRazorpayOrders } from "../modules/orders/order.service.js";
import { createJobLeaseStore } from "./jobLease.model.js";
import { runWithRenewingLease } from "./jobLeaseRunner.js";
import { logger } from "../common/logger.js";

const DEFAULT_INTERVAL_MS = 60_000;
const MIN_INTERVAL_MS = 10_000;

let expiryTimer: ReturnType<typeof setInterval> | undefined;
let activeRun: Promise<void> | undefined;
const workerId = randomUUID();
const LEASE_NAME = "unpaid-order-expiry";
const LEASE_MS = 5 * 60_000;
const HEARTBEAT_MS = 30_000;
const leaseStore = createJobLeaseStore(LEASE_NAME, LEASE_MS);

/**
 * Processes unpaid Razorpay orders whose payment deadlines have passed.
 * The order service is responsible for cancelling expired orders
 * and restoring inventory safely.
 */
function runExpiryCheck(): Promise<void> {
  if (activeRun) return activeRun;

  activeRun = (async () => {
    try {
      // A fresh owner token fences late renewals/releases from prior runs,
      // even if this same API process acquires the next scheduled run.
      const ownerId = randomUUID();
      const expiredCount = await runWithRenewingLease(
        leaseStore,
        ownerId,
        expireUnpaidRazorpayOrders,
        {
          leaseMs: LEASE_MS,
          heartbeatMs: HEARTBEAT_MS,
          onEvent: (event, error) => {
            const fields = {
              workerId,
              lease: LEASE_NAME,
              message: error instanceof Error ? error.message : undefined,
            };
            if (event === "ownership_lost") {
              logger.warn("job_lease_ownership_lost", fields);
            } else {
              logger.error(`job_lease_${event}`, fields);
            }
          },
        },
      );
      if (expiredCount !== undefined && expiredCount > 0) {
        logger.info("unpaid_orders_expired", { count: expiredCount, workerId });
      }
    } catch (error: unknown) {
      // No rapid retries: unsuccessful scans are naturally retried on the
      // next interval against the durable order state in MongoDB.
      logger.error("unpaid_order_expiry_failed", { workerId, message: error instanceof Error ? error.message : "unknown" });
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
export function startUnpaidOrderExpiryJob(intervalMs = DEFAULT_INTERVAL_MS): void {
  if (expiryTimer) return;

  if (!Number.isSafeInteger(intervalMs) || intervalMs < MIN_INTERVAL_MS) {
    throw new Error("Order expiry interval must be a safe integer of at least 10 seconds.");
  }

  logger.info("unpaid_order_expiry_job_started", { intervalMs, workerId });

  void runExpiryCheck();
  expiryTimer = setInterval(() => { void runExpiryCheck(); }, intervalMs);
  expiryTimer.unref?.();
}

/** Stops future scheduled checks and awaits the active leased scan. */
export async function stopUnpaidOrderExpiryJob(): Promise<void> {
  if (expiryTimer) {
    clearInterval(expiryTimer);
    expiryTimer = undefined;
    logger.info("unpaid_order_expiry_job_stopped", { workerId });
  }

  await activeRun;
}
