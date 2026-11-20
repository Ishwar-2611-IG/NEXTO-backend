import type { Request, Response } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";
import { StoreContent } from "./storeContent.model.js";
import { storeContentSchema } from "./storeContent.validation.js";

const DEFAULT_CONTENT = {
  banners: [],
  announcement: {
    text: "Complimentary express shipping on orders above ₹2,999",
    isActive: false,
    bgColor: "#1F3A2E",
    textColor: "#FFFFFF",
  },
  collections: [],
  policies: {
    "privacy-policy": {
      title: "Privacy Policy",
      content: "# Privacy Policy\n\nDescribe how NEXTO collects, stores, and protects customer information.",
      lastUpdated: "",
    },
    "terms-of-service": {
      title: "Terms of Service",
      content: "# Terms of Service\n\nOutline the terms governing purchases and usage of the NEXTO storefront.",
      lastUpdated: "",
    },
    "refund-policy": {
      title: "Refund Policy",
      content: "# Refund Policy\n\nDetail return windows, eligibility criteria, and refund timelines for customers.",
      lastUpdated: "",
    },
    "shipping-policy": {
      title: "Shipping Policy",
      content: "# Shipping Policy\n\nSpecify dispatch timelines, delivery partners, and shipping thresholds.",
      lastUpdated: "",
    },
  },
};

async function getContent() {
  const saved = await StoreContent.findOne({ key: "storefront" }).lean().exec();
  if (!saved) return { content: DEFAULT_CONTENT, initialized: false };
  return {
    content: {
      banners: saved.banners,
      announcement: saved.announcement,
      collections: saved.collections,
      policies: saved.policies,
    },
    initialized: true,
  };
}

export const getPublicStoreContentController = asyncHandler(
  async (_req: Request, res: Response) => {
    res.status(200).json({ success: true, data: await getContent() });
  },
);

export const getAdminStoreContentController = asyncHandler(
  async (_req: Request, res: Response) => {
    res.status(200).json({ success: true, data: await getContent() });
  },
);

export const updateAdminStoreContentController = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.auth?.userId) throw AppError.unauthorized();
    const parsed = storeContentSchema.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest(
        "Invalid storefront content",
        "VALIDATION_ERROR",
        parsed.error.flatten().fieldErrors,
      );
    }

    const saved = await StoreContent.findOneAndUpdate(
      { key: "storefront" },
      { $set: parsed.data },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    ).lean().exec();
    if (!saved) {
      throw new AppError(500, "Storefront content could not be saved", "CONTENT_SAVE_FAILED");
    }
    await recordAuditEvent({
      actorUserId: req.auth.userId,
      action: "content.updated",
      entityType: "content",
      entityId: "storefront",
      requestId: res.getHeader("x-request-id")?.toString(),
      ipAddress: req.ip,
    });
    res.status(200).json({
      success: true,
      message: "Storefront content saved",
      data: {
        content: {
          banners: saved.banners,
          announcement: saved.announcement,
          collections: saved.collections,
          policies: saved.policies,
        },
        initialized: true,
      },
    });
  },
);
