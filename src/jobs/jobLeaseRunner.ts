export interface JobLeaseOperations {
  acquire(ownerId: string): Promise<boolean>;
  renew(ownerId: string): Promise<boolean>;
  release(ownerId: string): Promise<void>;
}

export type LeaseEvent = "renewal_failed" | "ownership_lost" | "release_failed";

type ScheduleHeartbeat = (tick: () => void, intervalMs: number) => () => void;

interface LeaseRunOptions {
  leaseMs: number;
  heartbeatMs: number;
  onEvent: (event: LeaseEvent, error?: unknown) => void;
  schedule?: ScheduleHeartbeat;
  now?: () => number;
}

const scheduleHeartbeat: ScheduleHeartbeat = (tick, intervalMs) => {
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
};

/**
 * A single leased run with non-overlapping heartbeat updates.
 * The store must renew/release only the same per-run owner token; renewal must
 * never recreate an expired/missing lease. A lost lease cannot abort a task
 * already in progress, so task side effects still need transactional guards.
 */
export async function runWithRenewingLease<T>(
  store: JobLeaseOperations,
  ownerId: string,
  task: () => Promise<T>,
  options: LeaseRunOptions,
): Promise<T | undefined> {
  if (!Number.isSafeInteger(options.leaseMs) || !Number.isSafeInteger(options.heartbeatMs) ||
      options.heartbeatMs <= 0 || options.heartbeatMs >= options.leaseMs) {
    throw new Error("Lease heartbeat must be positive and shorter than the lease.");
  }

  const now = options.now ?? (() => performance.now());
  let deadline = now() + options.leaseMs;
  if (!await store.acquire(ownerId)) return undefined;

  let stopped = false;
  let renewal: Promise<void> | undefined;
  let cancelHeartbeat: (() => void) | undefined;
  const loseLease = () => {
    if (stopped) return;
    stopped = true;
    cancelHeartbeat?.();
    options.onEvent("ownership_lost");
  };

  const tick = () => {
    if (stopped) return;
    // A failed/slow renewal does not authorize work beyond the last confirmed lease.
    if (now() >= deadline) {
      loseLease();
      return;
    }
    if (renewal) return;
    const renewalStartedAt = now();
    renewal = (async () => {
      try {
        const renewed = await store.renew(ownerId);
        if (stopped) return;
        if (!renewed) {
          loseLease();
          return;
        }
        deadline = renewalStartedAt + options.leaseMs;
        if (now() >= deadline) loseLease();
      } catch (error: unknown) {
        if (stopped) return;
        options.onEvent("renewal_failed", error);
        // Retry on the next heartbeat while the last confirmed lease is valid.
        if (now() >= deadline) loseLease();
      }
    })().finally(() => { renewal = undefined; });
  };

  try {
    // A delayed acquisition response must not start a task on an expired lease.
    if (now() >= deadline) {
      loseLease();
      return undefined;
    }
    cancelHeartbeat = (options.schedule ?? scheduleHeartbeat)(tick, options.heartbeatMs);
    return await task();
  } finally {
    stopped = true;
    cancelHeartbeat?.();
    // Release is conditional on this owner token; an already started renewal
    // cannot resurrect a deleted lease or affect another owner's lease.
    // Do not wait for a stuck heartbeat before trying to release ownership.
    try {
      await store.release(ownerId);
    } catch (error: unknown) {
      options.onEvent("release_failed", error);
    }
  }
}
