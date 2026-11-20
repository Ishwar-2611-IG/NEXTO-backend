import type { Request, Response } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AuditLog } from "./auditLog.model.js";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  action: z.string().trim().max(120).optional(),
  entityType: z.string().trim().max(80).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
}).strict().refine(
  (query) => !query.from || !query.to || query.from <= query.to,
  { path: ["to"], message: "End date must be on or after start date" },
);
export const listAuditLogsController = asyncHandler(async (req: Request, res: Response) => {
  const query = querySchema.parse(req.query);
  const filter: Record<string, unknown> = {};
  if (query.action) {
    filter.action = new RegExp(query.action.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }
  if (query.entityType) filter.entityType = query.entityType;
  if (query.from || query.to) {
    const createdAt: Record<string, Date> = {};
    if (query.from) createdAt.$gte = new Date(`${query.from}T00:00:00.000Z`);
    if (query.to) {
      const endDate = new Date(`${query.to}T00:00:00.000Z`);
      endDate.setUTCDate(endDate.getUTCDate() + 1);
      createdAt.$lt = endDate;
    }
    filter.createdAt = createdAt;
  }
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).populate("actorUserId", "name email").sort({ createdAt: -1, _id: -1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean().exec(),
    AuditLog.countDocuments(filter).exec(),
  ]);
  res.status(200).json({ success: true, data: { logs, pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } } });
});
