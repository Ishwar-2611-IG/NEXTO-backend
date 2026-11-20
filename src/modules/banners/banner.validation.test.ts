import test from "node:test";
import assert from "node:assert/strict";
import { createBannerSchema, updateBannerSchema } from "./banner.validation.js";

const validBanner = {
  title: "New season",
  eyebrow: "NEXTO",
  description: "New arrivals for every day",
  image: {
    url: "https://res.cloudinary.com/demo/image/upload/nexto/banners/hero.jpg",
    publicId: "nexto/banners/hero",
    alt: "New season collection",
  },
  href: "/collections/new-arrivals",
  ctaLabel: "Shop now",
  isActive: true,
  sortOrder: 0,
};

test("banner creation accepts Cloudinary images and defaults optional fields", () => {
  const parsed = createBannerSchema.safeParse(validBanner);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.ctaLabel, "Shop now");
    assert.equal(parsed.data.isActive, true);
  }
});

test("banner validation rejects non-banner Cloudinary IDs and invalid schedules", () => {
  assert.equal(createBannerSchema.safeParse({
    ...validBanner,
    image: { ...validBanner.image, publicId: "nexto/products/hero" },
  }).success, false);
  assert.equal(createBannerSchema.safeParse({
    ...validBanner,
    startsAt: "2026-03-02T00:00:00.000Z",
    endsAt: "2026-03-01T00:00:00.000Z",
  }).success, false);
  assert.equal(updateBannerSchema.safeParse({ isActive: true }).success, true);
});
