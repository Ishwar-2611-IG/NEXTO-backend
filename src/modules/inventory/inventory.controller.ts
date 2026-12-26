import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";
import { listInventory, listInventoryLedger, adjustInventory, updateInventoryThreshold } from "./inventory.service.js";
import { inventoryListSchema, inventoryLedgerQuerySchema, adjustInventorySchema, updateInventoryThresholdSchema } from "./inventory.validation.js";

export const listInventoryController = asyncHandler(async (req, res) => {
  const input = inventoryListSchema.parse(req.query);
  res.status(200).json({ success: true, data: await listInventory(input) });
});

export const listInventoryLedgerController = asyncHandler(async (req, res) => {
  const input = inventoryLedgerQuerySchema.parse(req.query);
  res.status(200).json({ success: true, data: await listInventoryLedger(input) });
});

export const adjustInventoryController = asyncHandler(async (req, res) => {
  if (!req.auth?.userId) throw AppError.unauthorized();
  const input = adjustInventorySchema.parse(req.body);
  const ledger = await adjustInventory(input, req.auth.userId);
  await recordAuditEvent({ actorUserId: req.auth.userId, action: "inventory.adjusted", entityType: "inventory", entityId: `${input.productId}:${input.sku}`, requestId: res.getHeader("x-request-id")?.toString(), ipAddress: req.ip, metadata: { delta: input.delta, reason: input.reason } });
  res.status(201).json({ success: true, data: { ledger } });
});

export const updateInventoryThresholdController = asyncHandler(async (req, res) => {
  if (!req.auth?.userId) throw AppError.unauthorized();
  const input = updateInventoryThresholdSchema.parse(req.body);
  await updateInventoryThreshold(input);
  await recordAuditEvent({
    actorUserId: req.auth.userId,
    action: "inventory.threshold_updated",
    entityType: "inventory",
    entityId: `${input.productId}:${input.sku}`,
    requestId: res.getHeader("x-request-id")?.toString(),
    ipAddress: req.ip,
    metadata: { lowStockThreshold: input.lowStockThreshold },
  });
  res.status(200).json({ success: true, message: "Low-stock threshold updated" });
});
