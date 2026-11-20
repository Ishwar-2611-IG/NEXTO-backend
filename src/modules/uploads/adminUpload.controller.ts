import { isIP } from "node:net";
import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../../common/AppError.js";
import { asyncHandler } from "../../common/asyncHandler.js";
import { uploadImageToCloudinary } from "./upload.service.js";

const uploadInputSchema = z.object({
  folder: z.enum(["products", "banners"]).default("products"),
  url: z.string().trim().url().max(2000).optional(),
}).strict();

function validateRemoteImageUrl(value: string) {
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    isIP(host) ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw AppError.badRequest("Use a public HTTPS image URL", "INVALID_IMAGE_URL");
  }
}

export const adminImageUploadController = asyncHandler(async (req: Request, res: Response) => {
  const parsed = uploadInputSchema.safeParse(req.body);
  if (!parsed.success) throw AppError.badRequest("Invalid image upload request", "VALIDATION_ERROR", parsed.error.flatten().fieldErrors);
  if (parsed.data.folder === "banners" && req.auth?.role !== "admin") {
    throw AppError.forbidden("Only administrators can upload banner images", "INSUFFICIENT_PERMISSIONS");
  }
  if (!req.file && !parsed.data.url) throw AppError.badRequest("Upload a file or provide an image URL", "IMAGE_REQUIRED");
  if (req.file && parsed.data.url) throw AppError.badRequest("Upload either a file or a URL, not both", "AMBIGUOUS_IMAGE_INPUT");

  if (parsed.data.url) validateRemoteImageUrl(parsed.data.url);
  const source = req.file?.buffer ?? parsed.data.url;
  if (!source) throw AppError.badRequest("Upload a file or provide an image URL", "IMAGE_REQUIRED");
  const result = await uploadImageToCloudinary(source, parsed.data.folder);
  res.status(201).json({
    success: true,
    message: "Image uploaded successfully",
    data: {
      url: result.secure_url,
      publicId: result.public_id,
      width: result.width,
      height: result.height,
      format: result.format,
    },
  });
});
