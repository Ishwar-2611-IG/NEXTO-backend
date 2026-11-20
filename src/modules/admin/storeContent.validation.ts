import { z } from "zod";

const bannerSchema = z.object({
  id: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(160),
  subtitle: z.string().trim().max(500),
  imageUrl: z.string().trim().max(2048),
  ctaText: z.string().trim().max(80),
  ctaLink: z.string().trim().max(2048),
  isActive: z.boolean(),
  order: z.number().int().min(0).max(1000),
}).strict();

const announcementSchema = z.object({
  text: z.string().trim().max(500),
  isActive: z.boolean(),
  bgColor: z.string().regex(/^#[\da-f]{6}$/i),
  textColor: z.string().regex(/^#[\da-f]{6}$/i),
}).strict();

const collectionSchema = z.object({
  id: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().min(1).max(160),
  imageUrl: z.string().trim().max(2048),
  isActive: z.boolean(),
}).strict();

const policySchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().max(30000),
  lastUpdated: z.string().max(40),
}).strict();

export const storeContentSchema = z.object({
  banners: z.array(bannerSchema).max(100),
  announcement: announcementSchema,
  collections: z.array(collectionSchema).max(100),
  policies: z.object({
    "privacy-policy": policySchema,
    "terms-of-service": policySchema,
    "refund-policy": policySchema,
    "shipping-policy": policySchema,
  }).strict(),
}).strict();

export type StoreContentInput = z.infer<typeof storeContentSchema>;
