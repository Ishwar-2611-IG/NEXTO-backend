
import type { Request, Response } from "express";
import { AppError } from "../../common/AppError.js";

import {
  uploadProductImage,
  removeProductImageFromProduct,
} from "./product-image.service.js";

export async function uploadProductImageController(
  req: Request,
  res: Response,
) {
  if (!req.file) {
    throw AppError.badRequest(
      'Please upload an image using the field name "image"',
    );
  }

  const image = await uploadProductImage(req.file.buffer);

  return res.status(201).json({
    success: true,
    message: "Product image uploaded successfully",
    data: image,
  });
}


export async function removeProductImageController(
  req: Request,
  res: Response,
) {
  const { productId } = req.params;
  const publicId = req.body?.publicId;

  if (
    typeof productId !== "string" ||
    typeof publicId !== "string" ||
    !publicId.trim()
  ) {
    throw AppError.badRequest(
      "Product ID and image public ID are required",
    );
  }

  const result = await removeProductImageFromProduct(
    productId,
    publicId,
  );

  return res.status(200).json({
    success: true,
    data: result,
  });
}
