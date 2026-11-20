import type { Request, Response } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";
import { bannerIdSchema, createBannerSchema, updateBannerSchema } from "./banner.validation.js";
import { createBanner, deleteBanner, listActiveBanners, listAdminBanners, updateBanner } from "./banner.service.js";

export const listActiveBannersController = asyncHandler(async (_req: Request, res: Response) => {
  const banners = await listActiveBanners();
  res.status(200).json({ success: true, data: { banners } });
});

export const listAdminBannersController = asyncHandler(async (_req: Request, res: Response) => {
  const banners = await listAdminBanners();
  res.status(200).json({ success: true, data: { banners } });
});

export const createBannerController = asyncHandler(async (req: Request, res: Response) => {
  const parsed = createBannerSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid banner data", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const banner = await createBanner(parsed.data);
  await recordAuditEvent({
    actorUserId: req.auth?.userId,
    action: "banner.created",
    entityType: "banner",
    entityId: String(banner._id),
    requestId: res.getHeader("x-request-id")?.toString(),
    ipAddress: req.ip,
  });
  res.status(201).json({ success: true, message: "Banner created successfully", data: { banner } });
});

export const updateBannerController = asyncHandler(async (req: Request, res: Response) => {
  const id = bannerIdSchema.safeParse(req.params.id);
  if (!id.success) throw AppError.badRequest("Invalid banner ID", "INVALID_BANNER_ID");
  const parsed = updateBannerSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid banner data", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  const banner = await updateBanner(id.data, parsed.data);
  await recordAuditEvent({
    actorUserId: req.auth?.userId,
    action: "banner.updated",
    entityType: "banner",
    entityId: id.data,
    requestId: res.getHeader("x-request-id")?.toString(),
    ipAddress: req.ip,
    metadata: { changedFields: Object.keys(parsed.data) },
  });
  res.status(200).json({ success: true, message: "Banner updated successfully", data: { banner } });
});

export const deleteBannerController = asyncHandler(async (req: Request, res: Response) => {
  const id = bannerIdSchema.safeParse(req.params.id);
  if (!id.success) throw AppError.badRequest("Invalid banner ID", "INVALID_BANNER_ID");
  await deleteBanner(id.data);
  await recordAuditEvent({
    actorUserId: req.auth?.userId,
    action: "banner.deleted",
    entityType: "banner",
    entityId: id.data,
    requestId: res.getHeader("x-request-id")?.toString(),
    ipAddress: req.ip,
  });
  res.status(200).json({ success: true, message: "Banner deleted successfully" });
});
