import type { Request, Response } from "express";
import { AppError } from "../../common/AppError.js";
import { asyncHandler } from "../../common/asyncHandler.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";
import { createRefundSchema } from "./refund.validation.js";
import { requestRefund } from "./refund.service.js";
export const createRefundController = asyncHandler(async (req: Request, res: Response) => {
  const parsed = createRefundSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid refund request", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  if (!req.auth?.userId) throw AppError.unauthorized();
  const key = req.header("Idempotency-Key");
  if (!key) throw AppError.badRequest("Idempotency-Key is required for refunds", "IDEMPOTENCY_KEY_REQUIRED");
  const refund = await requestRefund(req.auth.userId, parsed.data, key);
  await recordAuditEvent({ actorUserId: req.auth.userId, action: "payment.refund_requested", entityType: "refund", entityId: String(refund._id), requestId: res.getHeader("x-request-id")?.toString(), ipAddress: req.ip, metadata: { orderId: parsed.data.orderId, amount: refund.amount, status: refund.status } });
  res.status(202).json({ success: true, message: "Refund request submitted; final status is confirmed asynchronously", data: { refund } });
});
