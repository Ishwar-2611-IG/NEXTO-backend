import assert from "node:assert/strict";
import test from "node:test";
import { storeContentSchema } from "./storeContent.validation.js";

const validContent = {
  banners: [],
  announcement: {
    text: "Welcome",
    isActive: true,
    bgColor: "#1F3A2E",
    textColor: "#FFFFFF",
  },
  collections: [],
  policies: {
    "privacy-policy": { title: "Privacy", content: "Policy", lastUpdated: "" },
    "terms-of-service": { title: "Terms", content: "Terms", lastUpdated: "" },
    "refund-policy": { title: "Refunds", content: "Refunds", lastUpdated: "" },
    "shipping-policy": { title: "Shipping", content: "Shipping", lastUpdated: "" },
  },
};

test("store content accepts the validated CMS payload", () => {
  assert.equal(storeContentSchema.safeParse(validContent).success, true);
});

test("store content rejects invalid CSS colors and unknown fields", () => {
  assert.equal(
    storeContentSchema.safeParse({
      ...validContent,
      announcement: { ...validContent.announcement, bgColor: "url(javascript:alert(1))" },
    }).success,
    false,
  );
  assert.equal(storeContentSchema.safeParse({ ...validContent, extra: true }).success, false);
});
