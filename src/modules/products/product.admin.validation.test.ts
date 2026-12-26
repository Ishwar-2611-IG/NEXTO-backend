import test from "node:test";
import assert from "node:assert/strict";
import { createProductSchema, updateProductSchema } from "./product.validation.js";

const validProduct = {
  name: "Everyday Tee",
  slug: "everyday-tee",
  description: "A considered everyday t-shirt.",
  price: 79900,
  category: "T-Shirts",
  audience: "unisex",
  images: [{
    url: "https://res.cloudinary.com/demo/image/upload/nexto/products/front.jpg",
    publicId: "nexto/products/front",
    alt: "Front view",
  }],
  variants: [{
    sku: "EVERYDAY-TEE-M-OBSIDIAN",
    size: "M",
    color: "Obsidian",
    stock: 10,
    barcode: "123456789",
    pricePaise: 79900,
  }],
  tags: ["everyday"],
  material: "100% cotton",
  fitType: "Regular",
  careInstructions: [{ icon: "wash", text: "Machine wash cold" }],
  status: "active",
  isActive: true,
  featured: true,
  newArrival: false,
};

test("product schema accepts apparel, SEO, publishing and per-variant metadata", () => {
  const parsed = createProductSchema.safeParse(validProduct);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.variants[0]?.barcode, "123456789");
    assert.equal(parsed.data.status, "active");
  }
});

test("product schema rejects duplicate SKUs, long SEO fields, and inconsistent publishing state", () => {
  assert.equal(createProductSchema.safeParse({
    ...validProduct,
    metaTitle: "x".repeat(61),
  }).success, false);
  assert.equal(createProductSchema.safeParse({
    ...validProduct,
    status: "draft",
    isActive: true,
  }).success, false);
  assert.equal(createProductSchema.safeParse({
    ...validProduct,
    variants: [validProduct.variants[0], validProduct.variants[0]],
  }).success, false);
});

test("product PATCH preserves omitted fields and accepts explicit overrides", () => {
  assert.deepEqual(updateProductSchema.parse({ name: "Renamed" }), { name: "Renamed" });
  assert.deepEqual(updateProductSchema.parse({ featured: false, tags: [], images: [] }), { featured: false, tags: [], images: [] });
  assert.equal(updateProductSchema.safeParse({}).success, false);
  assert.equal(updateProductSchema.safeParse({ $set: { price: 10 } }).success, false);
  assert.equal(updateProductSchema.safeParse({ status: "draft", isActive: true }).success, false);
});

test("product creation still supplies the expected defaults", () => {
  const parsed = createProductSchema.parse({
    name: "Basic Tee", slug: "basic-tee", description: "A tee", price: 10000,
    category: "T-Shirts", variants: [{ sku: "BASIC-M", size: "M", color: "Black", stock: 2 }],
  });
  assert.equal(parsed.audience, "unisex");
  assert.equal(parsed.featured, false);
  assert.deepEqual(parsed.tags, []);
  assert.deepEqual(parsed.images, []);
  assert.deepEqual(parsed.careInstructions, []);
});
