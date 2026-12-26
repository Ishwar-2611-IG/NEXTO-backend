import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestTrace } from "./requestTrace.js";

/** Minimal structured JSON logger with async request correlation. Never pass secrets or raw bodies. */
type Level = "info" | "warn" | "error";
const requestContext = new AsyncLocalStorage<Partial<RequestTrace> & { requestId: string }>();
export function runWithRequestId<T>(requestId: string, callback: () => T, trace?: RequestTrace): T {
  return requestContext.run({ ...trace, requestId }, callback);
}
function write(level: Level, message: string, fields: Record<string, unknown> = {}) {
  const context = requestContext.getStore();
  const record = { timestamp: new Date().toISOString(), level, message, ...context, ...fields };
  const line = JSON.stringify(record);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
export const logger = {
  info: (message: string, fields?: Record<string, unknown>) => write("info", message, fields),
  warn: (message: string, fields?: Record<string, unknown>) => write("warn", message, fields),
  error: (message: string, fields?: Record<string, unknown>) => write("error", message, fields),
};
