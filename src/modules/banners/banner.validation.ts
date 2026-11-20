import { z } from "zod";

const bannerImageSchema = z.object({
  url: z.string().trim().url().max(2000),
  publicId: z.string().trim().regex(/^nexto\/banners\/[A-Za-z0-9_-]+$/),
  alt: z.string().trim().max(200).default(""),
}).strict().refine((image) => {
  try {
    const url = new URL(image.url);
    return url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      decodeURIComponent(url.pathname).includes(image.publicId);
  } catch {
    return false;
  }
}, {
  message: "Banner image must be hosted in Cloudinary and match its public ID",
  path: ["url"],
});

const bannerFields = z.object({
  title: z.string().trim().min(2).max(120),
  eyebrow: z.string().trim().max(100).default(""),
  description: z.string().trim().max(500).default(""),
  image: bannerImageSchema,
  mobileImage: bannerImageSchema.nullable().optional(),
  href: z.string().trim().min(1).max(500).default("/collections"),
  ctaLabel: z.string().trim().max(80).default("Shop now"),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
}).strict();

export const createBannerSchema = bannerFields.refine(
  (banner) => !banner.startsAt || !banner.endsAt || banner.endsAt > banner.startsAt,
  { message: "End date must be after the start date", path: ["endsAt"] },
);

export const updateBannerSchema = bannerFields.partial().strict().refine(
  (banner) => !banner.startsAt || !banner.endsAt || banner.endsAt > banner.startsAt,
  { message: "End date must be after the start date", path: ["endsAt"] },
).refine((banner) => Object.keys(banner).length > 0, {
  message: "Provide at least one field to update",
});

export const bannerIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Invalid banner ID");
export type CreateBannerInput = z.infer<typeof createBannerSchema>;
export type UpdateBannerInput = z.infer<typeof updateBannerSchema>;
