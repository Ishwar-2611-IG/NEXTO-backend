
import multer from "multer";
import type { RequestHandler } from "express";
import { AppError } from "../../common/AppError.js";

const allowedMimeTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

export function hasValidImageContent(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  if (mimeType === "image/png") {
    return buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  }

  if (mimeType === "image/avif") {
    if (
      buffer.length < 16 ||
      buffer.toString("ascii", 4, 8) !== "ftyp"
    ) {
      return false;
    }

    for (let offset = 8; offset + 4 <= buffer.length; offset += 4) {
      if (offset === 12) continue;
      const brand = buffer.toString("ascii", offset, offset + 4);
      if (brand === "avif" || brand === "avis") return true;
    }

    return false;
  }

  return (
    mimeType === "image/webp" &&
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  );
}

const parseImage = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },

  fileFilter: (_req, file, callback) => {
    if (!allowedMimeTypes.has(file.mimetype)) {
      return callback(
        new AppError(
          400,
          "Only JPEG, PNG, WebP, and AVIF images are allowed",
          "INVALID_IMAGE_TYPE",
        ),
      );
    }

    callback(null, true);
  },
}).single("image");

export const uploadProductImage: RequestHandler = (req, res, next) => {
  parseImage(req, res, (error) => {
    if (error) {
      return next(error);
    }

    if (req.file && !hasValidImageContent(req.file.buffer, req.file.mimetype)) {
      return next(
        new AppError(
          400,
          "Uploaded file contents do not match a supported image type",
          "INVALID_IMAGE_CONTENT",
        ),
      );
    }

    next();
  });
};
