import { AppError } from './AppError.js';

type BreakerOptions = { failureThreshold: number; resetTimeoutMs: number; timeoutMs: number; maxConcurrent: number; isFailure: (error: unknown) => boolean; now?: () => number };

export class CircuitBreaker {
  private failures = 0;
  private openedUntil = 0;
  private halfOpen = false;
  private generation = 0;
  private inFlight = 0;
  private readonly now: () => number;

  constructor(private readonly options: BreakerOptions) {
    this.now = options.now ?? Date.now;
  }

  /** Intended only for read operations; never retries or replays a provider mutation. */
  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.inFlight >= this.options.maxConcurrent || this.halfOpen || this.openedUntil > this.now()) {
      throw new AppError(503, 'Service temporarily unavailable. Please try again shortly.', 'UPSTREAM_CIRCUIT_OPEN');
    }
    const probe = this.openedUntil !== 0;
    const generation = this.generation;
    if (probe) this.halfOpen = true;
    this.inFlight += 1;

    // A timed-out SDK operation may still be active; retain its concurrency slot
    // until its promise settles rather than admitting unlimited hung requests.
    const actual = Promise.resolve().then(operation);
    void actual.then(() => { this.inFlight -= 1; }, () => { this.inFlight -= 1; });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        actual,
        new Promise<never>((_resolve, reject) => {
          timeout = setTimeout(() => reject(new AppError(504, 'Upstream request timed out. Please try again.', 'UPSTREAM_TIMEOUT')), this.options.timeoutMs);
        }),
      ]);
      if (this.generation === generation) {
        this.failures = 0;
        this.openedUntil = 0;
      }
      return result;
    } catch (error) {
      if (this.generation === generation) {
        if (this.options.isFailure(error)) {
          this.failures += 1;
          if (probe || this.failures >= this.options.failureThreshold) {
            this.openedUntil = this.now() + this.options.resetTimeoutMs;
            this.generation += 1;
          }
        } else if (probe) {
          // A provider business error still establishes connectivity.
          this.openedUntil = 0;
          this.failures = 0;
        }
      }
      throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
      if (probe) this.halfOpen = false;
    }
  }
}

/** Invalid resource IDs/business validation are not evidence of a provider outage. */
export function isProviderAvailabilityFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return true;
  const candidate = error as { statusCode?: unknown; status?: unknown; response?: { status?: unknown } };
  const status = Number(candidate.statusCode ?? candidate.status ?? candidate.response?.status);
  return !Number.isFinite(status) || status >= 500 || [401, 403, 408, 429].includes(status);
}
