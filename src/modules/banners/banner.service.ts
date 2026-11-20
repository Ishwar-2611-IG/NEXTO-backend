import { Types } from "mongoose";
import { AppError } from "../../common/AppError.js";
import { cloudinary } from "../../config/cloudinary.js";
import { Banner } from "./banner.model.js";
import type { CreateBannerInput, UpdateBannerInput } from "./banner.validation.js";

function validateBannerId(id: string) {
  if (!Types.ObjectId.isValid(id)) throw AppError.badRequest("Invalid banner ID", "INVALID_BANNER_ID");
}

export async function listAdminBanners() {
  return Banner.find().sort({ sortOrder: 1, createdAt: -1 }).lean().exec();
}

export async function listActiveBanners(now = new Date()) {
  return Banner.find({
    isActive: true,
    $and: [
      { $or: [{ startsAt: { $exists: false } }, { startsAt: null }, { startsAt: { $lte: now } }] },
      { $or: [{ endsAt: { $exists: false } }, { endsAt: null }, { endsAt: { $gt: now } }] },
    ],
  }).sort({ sortOrder: 1, createdAt: -1 }).lean().exec();
}

export async function createBanner(input: CreateBannerInput) {
  const { mobileImage, startsAt, endsAt, ...fields } = input;
  return Banner.create({
    ...fields,
    ...(mobileImage ? { mobileImage } : {}),
    ...(startsAt ? { startsAt } : {}),
    ...(endsAt ? { endsAt } : {}),
  });
}

export async function updateBanner(id: string, input: UpdateBannerInput) {
  validateBannerId(id);
  const setFields = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined && value !== null),
  );
  const update: Record<string, unknown> = {};
  if (Object.keys(setFields).length > 0) update.$set = setFields;
  const unsetFields = Object.fromEntries(
    (["mobileImage", "startsAt", "endsAt"] as const)
      .filter((key) => input[key] === null)
      .map((key) => [key, 1]),
  );
  if (Object.keys(unsetFields).length > 0) update.$unset = unsetFields;
  const updated = await Banner.findByIdAndUpdate(id, update, {
    new: true,
    runValidators: true,
  }).exec();
  if (!updated) throw AppError.notFound("Banner not found", "BANNER_NOT_FOUND");
  return updated;
}

function collectImageIds(value: { image?: { publicId?: string }; mobileImage?: { publicId?: string } | null }) {
  return [...new Set([value.image?.publicId, value.mobileImage?.publicId].filter(
    (id): id is string => typeof id === "string" && /^nexto\/banners\/[A-Za-z0-9_-]+$/.test(id),
  ))];
}

export async function deleteBanner(id: string) {
  validateBannerId(id);
  const banner = await Banner.findById(id).lean().exec();
  if (!banner) throw AppError.notFound("Banner not found", "BANNER_NOT_FOUND");

  for (const publicId of collectImageIds(banner)) {
    const shared = await Banner.exists({
      _id: { $ne: id },
      $or: [{ "image.publicId": publicId }, { "mobileImage.publicId": publicId }],
    }).exec();
    if (shared) continue;
    const result = await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
    if (result.result !== "ok" && result.result !== "not found") {
      throw new AppError(502, "Banner image cleanup failed; the banner was not deleted", "BANNER_IMAGE_CLEANUP_FAILED");
    }
  }

  await Banner.deleteOne({ _id: id }).exec();
  return { deleted: true };
}
