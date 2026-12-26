import type { Request, Response } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { listPaymentIssues, updatePaymentIssue } from "./paymentIssue.service.js";
import { listSchema, resolveSchema } from "./paymentIssue.validation.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";

export const listPaymentIssuesController = asyncHandler(async (req: Request, res: Response) => {
  const query = listSchema.parse(req.query);
  const issues = await listPaymentIssues(query);
  res.status(200).json({ success: true, data: { issues } });
});

export const updatePaymentIssueController = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth?.userId) throw AppError.unauthorized();
  const id = req.params.issueId;
  if (typeof id !== "string" || !/^[a-f\d]{24}$/i.test(id)) throw AppError.badRequest("Invalid payment issue ID");
  const input = resolveSchema.parse(req.body);
  const issue = await updatePaymentIssue(id, input, req.auth.userId);
  await recordAuditEvent({ actorUserId: req.auth.userId, action: "payment_issue.updated", entityType: "payment_issue", entityId: String(issue._id), requestId: res.getHeader("x-request-id")?.toString(), ipAddress: req.ip, metadata: { status: issue.status, type: issue.type } });
  res.status(200).json({ success: true, data: { issue } });
});
