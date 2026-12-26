/** Cumulative, per-process Prometheus buckets. Fixed labels avoid cardinality explosions. */
const LATENCY_BUCKETS_MS = [5, 10, 25, 50, 100, 200, 300, 500, 750, 1000, 2000, 5000, 10000] as const;

export class HttpMetrics {
  private total = 0;
  private errors = 0;
  private totalDurationMs = 0;
  private histogramCount = 0;
  private histogramSum = 0;
  private readonly buckets = LATENCY_BUCKETS_MS.map(() => 0);

  observe(durationMs: number, statusCode: number, operational = false): void {
    this.total += 1;
    if (statusCode >= 500) this.errors += 1;
    this.totalDurationMs += durationMs;
    if (operational) return;
    this.histogramCount += 1;
    this.histogramSum += durationMs / 1000;
    LATENCY_BUCKETS_MS.forEach((bound, index) => {
      if (durationMs <= bound) this.buckets[index] = (this.buckets[index] ?? 0) + 1;
    });
  }

  render(): string {
    return [
      '# HELP nexto_http_requests_total Total completed HTTP requests',
      '# TYPE nexto_http_requests_total counter',
      `nexto_http_requests_total ${this.total}`,
      '# HELP nexto_http_5xx_total Total HTTP 5xx responses',
      '# TYPE nexto_http_5xx_total counter',
      `nexto_http_5xx_total ${this.errors}`,
      '# HELP nexto_http_duration_ms_total Sum of completed request durations in milliseconds',
      '# TYPE nexto_http_duration_ms_total counter',
      `nexto_http_duration_ms_total ${this.totalDurationMs}`,
      '# HELP nexto_http_request_duration_seconds HTTP request duration excluding operational probes',
      '# TYPE nexto_http_request_duration_seconds histogram',
      ...LATENCY_BUCKETS_MS.map((bound, index) => `nexto_http_request_duration_seconds_bucket{le="${bound / 1000}"} ${this.buckets[index]}`),
      `nexto_http_request_duration_seconds_bucket{le="+Inf"} ${this.histogramCount}`,
      `nexto_http_request_duration_seconds_sum ${this.histogramSum}`,
      `nexto_http_request_duration_seconds_count ${this.histogramCount}`,
      '',
    ].join('\n');
  }
}
