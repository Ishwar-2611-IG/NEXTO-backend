
import type { UploadApiResponse } from "cloudinary";
import { cloudinary } from "../../config/cloudinary.js";
import { AppError } from "../../common/AppError.js";

export function uploadImageToCloudinary(
  source: Buffer | string,
  folder: "products" | "banners",
): Promise<UploadApiResponse> {
  const options = {
    folder: `nexto/${folder}`,
    resource_type: "image" as const,
    allowed_formats: ["jpg", "jpeg", "png", "webp", "avif"],
  };

  if (typeof source === "string") {
    return cloudinary.uploader.upload(source, options).catch(() => {
      throw new AppError(502, "Unable to import image into Cloudinary", "IMAGE_UPLOAD_FAILED");
    });
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      options,
      (error, result) => {
        if (error || !result) {
          reject(
            new AppError(
              502,
              "Unable to upload image",
              "IMAGE_UPLOAD_FAILED",
            ),
          );
          return;
        }

        resolve(result);
      },
    );

    stream.end(source);
  });
}

export function uploadProductImage(buffer: Buffer): Promise<UploadApiResponse> {
  return uploadImageToCloudinary(buffer, "products");
}
