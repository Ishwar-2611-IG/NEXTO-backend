import type { Request, Response } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { PaymentIssue } from "./paymentIssue.model.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";

const listSchema = z.object({ status: z.enum(["open", "investigating", "resolved", "auto_refund_requested"]).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).strict();
const resolveSchema = z.object({ status: z.enum(["investigating", "resolved", "auto_refund_requested"]), resolution: z.string().trim().max(1000).default("") }).strict();

export const listPaymentIssuesController = asyncHandler(async (req: Request, res: Response) => {
  const query = listSchema.parse(req.query);
  const issues = await PaymentIssue.find(query.status ? { status: query.status } : {}).sort({ createdAt: -1 }).limit(query.limit).lean().exec();
  res.status(200).json({ success: true, data: { issues } });
});

export const updatePaymentIssueController = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth?.userId) throw AppError.unauthorized();
  const id = req.params.issueId;
  if (typeof id !== "string" || !/^[a-f\d]{24}$/i.test(id)) throw AppError.badRequest("Invalid payment issue ID");
  const input = resolveSchema.parse(req.body);
  const issue = await PaymentIssue.findByIdAndUpdate(id, { $set: { status: input.status, resolution: input.resolution, ...(input.status === "resolved" ? { resolvedBy: req.auth.userId, resolvedAt: new Date() } : {}) } }, { new: true, runValidators: true }).exec();
  if (!issue) throw AppError.notFound("Payment issue not found");
  await recordAuditEvent({ actorUserId: req.auth.userId, action: "payment_issue.updated", entityType: "payment_issue", entityId: String(issue._id), requestId: res.getHeader("x-request-id")?.toString(), ipAddress: req.ip, metadata: { status: issue.status, type: issue.type } });
  res.status(200).json({ success: true, data: { issue } });
});
