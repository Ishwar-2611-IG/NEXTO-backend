import type { Request, Response } from "express";
import { AppError } from "../../common/AppError.js";
import * as service from "./wishlist.service.js";

function userId(req: Request): string {
  const id = req.auth?.userId;
  if (!id) throw AppError.unauthorized();
  return id;
}

export async function listWishlistController(req: Request, res: Response) {
  const items = await service.listWishlist(userId(req));
  res.status(200).json({ success: true, data: { items } });
}

export async function addToWishlistController(req: Request, res: Response) {
  const item = await service.addToWishlist(userId(req), req.body.productId);
  res.status(201).json({ success: true, message: "Added to wishlist", data: { item } });
}

export async function removeFromWishlistController(req: Request, res: Response) {
  await service.removeFromWishlist(userId(req), req.params.productId as string);
  res.status(200).json({ success: true, message: "Removed from wishlist" });
}

export async function clearWishlistController(req: Request, res: Response) {
  const result = await service.clearWishlist(userId(req));
  res.status(200).json({ success: true, message: "Wishlist cleared", data: result });
}
