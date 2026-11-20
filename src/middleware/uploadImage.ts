
import multer from "multer";
import type { RequestHandler } from "express";
import { AppError } from "../common/AppError.js";
import { hasValidImageContent } from "../modules/uploads/upload.middleware.js";

const allowedMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
];

const parseImage = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
  fileFilter(_req, file, callback) {
    if (!allowedMimeTypes.includes(file.mimetype)) {
      return callback(
        AppError.badRequest(
          "Only JPEG, PNG, WebP, and AVIF images are allowed",
        ),
      );
    }

    callback(null, true);
  },
});

export const uploadImage = {
  single(fieldName: string): RequestHandler {
    const parse = parseImage.single(fieldName);

    return (req, res, next) => {
      parse(req, res, (error) => {
        if (error) return next(error);

        if (
          req.file &&
          !hasValidImageContent(req.file.buffer, req.file.mimetype)
        ) {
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
  },
};

