import { randomBytes, randomUUID } from 'node:crypto';

export type RequestTrace = { requestId: string; traceId: string; spanId: string; parentSpanId?: string };
/** Accept only W3C version-00 trace contexts with valid, nonzero identifiers. */
export function createRequestTrace(requestId?: string, traceparent?: string): RequestTrace {
  const match = /^00-([a-f0-9]{32})-([a-f0-9]{16})-[a-f0-9]{2}$/.exec(traceparent ?? '');
  const traceId = match?.[1];
  const parentSpanId = match?.[2];
  const valid = traceId && parentSpanId && !/^0+$/.test(traceId) && !/^0+$/.test(parentSpanId);
  return {
    requestId: requestId && /^[A-Za-z0-9_.:-]{1,120}$/.test(requestId) ? requestId : randomUUID(),
    traceId: valid ? traceId : randomBytes(16).toString('hex'),
    spanId: randomBytes(8).toString('hex'),
    ...(valid ? { parentSpanId } : {}),
  };
}
