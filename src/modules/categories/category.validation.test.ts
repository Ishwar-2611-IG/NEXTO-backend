import assert from "node:assert/strict";
import test from "node:test";
import { createCategorySchema, reorderCategoriesSchema } from "./category.validation.js";

test("category input accepts a parent and media URLs with a stable sort order", () => {
  const parsed = createCategorySchema.parse({
    name: "Shoes",
    slug: "shoes",
    parentId: "65b000000000000000000001",
    imageUrl: "https://cdn.example.com/shoes.jpg",
    thumbnailUrl: "https://cdn.example.com/shoes-thumb.jpg",
    bannerUrl: "https://cdn.example.com/shoes-banner.jpg",
    sortOrder: 3,
  });
  assert.equal(parsed.parentId, "65b000000000000000000001");
  assert.equal(parsed.sortOrder, 3);
});

test("category ordering rejects duplicate IDs", () => {
  assert.equal(
    reorderCategoriesSchema.safeParse({
      categoryIds: [
        "65b000000000000000000001",
        "65b000000000000000000001",
      ],
    }).success,
    false,
  );
});
