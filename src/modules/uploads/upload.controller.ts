
import type { Request, Response } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { uploadProductImage as uploadToCloudinary } from "./upload.service.js";

export const uploadProductImageController = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.file) {
      throw new AppError(
        400,
        "Please select an image to upload",
        "IMAGE_REQUIRED",
      );
    }

    const result = await uploadToCloudinary(req.file.buffer);

    res.status(201).json({
      success: true,
      message: "Image uploaded successfully",
      data: {
        url: result.secure_url,
        publicId: result.public_id,
        format: result.format,
        width: result.width,
        height: result.height,
      },
    });
  },
);
