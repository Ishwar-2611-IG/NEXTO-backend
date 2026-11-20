import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasValidImageContent } from "./upload.middleware.js";

describe("hasValidImageContent", () => {
  it("accepts supported image signatures matching the declared MIME type", () => {
    assert.equal(
      hasValidImageContent(Buffer.from([0xff, 0xd8, 0xff]), "image/jpeg"),
      true,
    );
    assert.equal(
      hasValidImageContent(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        "image/png",
      ),
      true,
    );
    assert.equal(
      hasValidImageContent(
        Buffer.from("RIFFxxxxWEBP", "ascii"),
        "image/webp",
      ),
      true,
    );
    assert.equal(
      hasValidImageContent(
        Buffer.from("\0\0\0\x18ftypavif\0\0\0\0mif1avif", "binary"),
        "image/avif",
      ),
      true,
    );
  });

  it("rejects unsupported or mismatched image signatures", () => {
    assert.equal(hasValidImageContent(Buffer.from("not an image"), "image/jpeg"), false);
    assert.equal(
      hasValidImageContent(Buffer.from([0xff, 0xd8, 0xff]), "image/png"),
      false,
    );
    assert.equal(hasValidImageContent(Buffer.alloc(0), "image/webp"), false);
  });
});