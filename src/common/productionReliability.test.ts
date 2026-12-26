import assert from 'node:assert/strict';
import { it } from 'node:test';
import { HttpMetrics } from './httpMetrics.js';
import { createRequestTrace } from './requestTrace.js';
import { CircuitBreaker, isProviderAvailabilityFailure } from './circuitBreaker.js';

it('exports cumulative histogram buckets without operational probes', () => {
  const metrics = new HttpMetrics();
  metrics.observe(10, 200);
  metrics.observe(110, 503);
  metrics.observe(5000, 200, true);
  const output = metrics.render();
  assert.ok(output.includes('nexto_http_requests_total 3\n'));
  assert.ok(output.includes('nexto_http_5xx_total 1\n'));
  assert.ok(output.includes('nexto_http_request_duration_seconds_bucket{le="0.005"} 0\n'));
  assert.ok(output.includes('nexto_http_request_duration_seconds_bucket{le="0.01"} 1\n'));
  assert.ok(output.includes('nexto_http_request_duration_seconds_bucket{le="0.2"} 2\n'));
  assert.ok(output.includes('nexto_http_request_duration_seconds_bucket{le="+Inf"} 2\n'));
  assert.ok(output.includes('nexto_http_request_duration_seconds_count 2\n'));
});

it('retains trace ID and generates child span', () => {
  const traceId = 'a'.repeat(32);
  const spanId = 'b'.repeat(16);
  const trace = createRequestTrace('your-request-id', '00-' + traceId + '-' + spanId + '-01');
  assert.equal(trace.traceId, traceId);
  assert.equal(trace.parentSpanId, spanId);
  assert.equal(trace.requestId, 'your-request-id');
  assert.notEqual(trace.spanId, spanId);
  assert.match(trace.spanId, /^[0-9a-f]{16}$/);
});

it('rejects malformed trace contexts and unsafe request IDs', () => {
  const trace = createRequestTrace('bad\tinput', '00-' + '0'.repeat(32) + '-' + 'b'.repeat(16) + '-01');
  assert.match(trace.traceId, /^[0-9a-f]{32}$/);
  assert.notEqual(trace.traceId, '0'.repeat(32));
  assert.notEqual(trace.requestId, 'bad\tinput');
  assert.equal(trace.parentSpanId, undefined);
});

it('opens after outage, only allows one recovery probe and closes after success', async () => {
  let now = 0;
  const circuit = new CircuitBreaker({ failureThreshold: 2, resetTimeoutMs: 30, timeoutMs: 100, maxConcurrent: 4, isFailure: isProviderAvailabilityFailure, now: () => now });
  const unavailable = () => Promise.reject({ statusCode: 503 });
  await assert.rejects(circuit.run(unavailable));
  await assert.rejects(circuit.run(unavailable));
  await assert.rejects(circuit.run(() => Promise.resolve('ignored')), { code: 'UPSTREAM_CIRCUIT_OPEN' });
  now = 31;
  let complete!: (value: string) => void;
  const probe = circuit.run(() => new Promise<string>((resolve) => { complete = resolve; }));
  await assert.rejects(circuit.run(() => Promise.resolve('blocked')), { code: 'UPSTREAM_CIRCUIT_OPEN' });
  complete('recovered');
  assert.equal(await probe, 'recovered');
  assert.equal(await circuit.run(() => Promise.resolve('available')), 'available');
});

it('does not open on invalid IDs and counts rate-limits and transport failures', async () => {
  const circuit = new CircuitBreaker({ failureThreshold: 1, resetTimeoutMs: 100, timeoutMs: 100, maxConcurrent: 4, isFailure: isProviderAvailabilityFailure });
  await assert.rejects(circuit.run(() => Promise.reject({ statusCode: 404 })));
  assert.equal(await circuit.run(() => Promise.resolve('ok')), 'ok');
  assert.equal(isProviderAvailabilityFailure({ statusCode: 400 }), false);
  assert.equal(isProviderAvailabilityFailure({ statusCode: 429 }), true);
  assert.equal(isProviderAvailabilityFailure(new Error('connection refused')), true);
  await assert.rejects(circuit.run(() => Promise.reject({ statusCode: 429 })));
  await assert.rejects(circuit.run(() => Promise.resolve('ignored')), { code: 'UPSTREAM_CIRCUIT_OPEN' });
});

it('times out a hanging read without replay and bounds pending calls', async () => {
  const circuit = new CircuitBreaker({ failureThreshold: 3, resetTimeoutMs: 100, timeoutMs: 10, maxConcurrent: 1, isFailure: isProviderAvailabilityFailure });
  let complete!: (value: string) => void;
  let attempts = 0;
  await assert.rejects(circuit.run(() => { attempts++; return new Promise<string>((resolve) => { complete = resolve; }); }), { code: 'UPSTREAM_TIMEOUT' });
  await assert.rejects(circuit.run(() => Promise.resolve('not started')), { code: 'UPSTREAM_CIRCUIT_OPEN' });
  assert.equal(attempts, 1);
  complete('late completion');
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(await circuit.run(() => Promise.resolve('next')), 'next');
});
