import { logger } from "../../common/logger.js";
import { AuditLog } from "./auditLog.model.js";
/** Metadata must be deliberately selected by callers; never pass secrets or raw request bodies. */
export async function recordAuditEvent(event: {
  actorUserId?: string | undefined; action: string; entityType: string; entityId: string;
  requestId?: string | undefined; ipAddress?: string | undefined; metadata?: Record<string, unknown> | undefined;
}) {
  try {
    await AuditLog.create({
      ...(event.actorUserId ? { actorUserId: event.actorUserId } : {}),
      action: event.action, entityType: event.entityType, entityId: event.entityId,
      requestId: event.requestId ?? "", ipAddress: event.ipAddress ?? "",
      metadata: event.metadata ?? {},
    });
  } catch (error) {
    // Audit failures are operationally important but should not silently alter
    // the outcome of a completed business mutation. Alerting should monitor this.
    logger.error("audit_event_write_failed", { action: event.action, error: error instanceof Error ? error.message : "unknown" });
  }
}
