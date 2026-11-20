
import { cloudinary } from "../../config/cloudinary.js";
import mongoose from "mongoose";
import { AppError } from "../../common/AppError.js";
import { Product } from "./product.model.js";

export function uploadProductImage(buffer: Buffer): Promise<{
  url: string;
  publicId: string;
}> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "nexto/products",
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp", "avif"],
      },
      (error, result) => {
        if (error) return reject(error);

        if (!result) {
          return reject(new Error("Cloudinary returned no upload result"));
        }

        resolve({
          url: result.secure_url,
          publicId: result.public_id,
        });
      },
    );

    stream.end(buffer);
  });
}

export async function deleteProductImage(publicId: string): Promise<void> {
  const result = await cloudinary.uploader.destroy(publicId, {
    resource_type: "image",
  });

  if (result.result !== "ok" && result.result !== "not found") {
    throw new Error("Failed to delete product image");
  }
}


export async function removeProductImageFromProduct(
  productId: string,
  publicId: string,
) {
  if (!mongoose.isValidObjectId(productId)) {
    throw AppError.badRequest("Invalid product ID");
  }

  if (!/^nexto\/products\/[A-Za-z0-9_-]+$/.test(publicId)) {
    throw AppError.badRequest("Invalid product image ID");
  }

  const product = await Product.findById(productId).exec();

  if (!product) {
    throw AppError.notFound("Product not found");
  }

  const imageExists = product.images.some(
    (image) => image.publicId === publicId,
  );

  if (!imageExists) {
    throw AppError.notFound("Image not found on this product");
  }

  // Remove the image reference from MongoDB first.
  await Product.updateOne(
    { _id: productId, "images.publicId": publicId },
    { $pull: { images: { publicId } } },
  ).exec();

  // Never delete the Cloudinary asset if another product uses it.
  const stillUsed = await Product.exists({
    "images.publicId": publicId,
  }).exec();

  if (stillUsed) {
    return {
      removed: true,
      cloudinaryDeleted: false,
      message: "Image removed from this product; still used elsewhere",
    };
  }

  try {
    await deleteProductImage(publicId);

    return {
      removed: true,
      cloudinaryDeleted: true,
      message: "Product image removed successfully",
    };
  } catch {
    // The product reference is already removed; cleanup can be retried later.
    return {
      removed: true,
      cloudinaryDeleted: false,
      message: "Image removed from product; Cloudinary cleanup is pending",
    };
  }
}
