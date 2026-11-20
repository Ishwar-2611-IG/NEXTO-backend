
import type { Request, Response } from "express";
import { AppError } from "../../common/AppError.js";
import * as cartService from "./cart.service.js";

function getAuthenticatedUserId(req: Request): string {
  const userId = req.auth?.userId;

  if (!userId) {
    throw new AppError(401, "Authentication required", "UNAUTHORIZED");
  }

  return userId;
}

export async function getCartController(
  req: Request,
  res: Response
) {
  const cart = await cartService.getCart(getAuthenticatedUserId(req));

  res.status(200).json({
    success: true,
    message: "Cart retrieved successfully",
    data: { cart },
  });
}

export async function addCartItemController(
  req: Request,
  res: Response
) {
  const cart = await cartService.addCartItem(
    getAuthenticatedUserId(req),
    req.body
  );

  res.status(200).json({
    success: true,
    message: "Item added to cart successfully",
    data: { cart },
  });
}

export async function updateCartItemController(
  req: Request,
  res: Response
) {
  const itemId = req.params.itemId;

  if (typeof itemId !== "string" || !/^[a-f\d]{24}$/i.test(itemId)) {
    throw new AppError(400, "Invalid cart item ID", "INVALID_CART_ITEM_ID");
  }

  const cart = await cartService.updateCartItem(
    getAuthenticatedUserId(req),
    itemId,
    req.body
  );

  res.status(200).json({
    success: true,
    message: "Cart quantity updated successfully",
    data: { cart },
  });
}

export async function removeCartItemController(
  req: Request,
  res: Response
) {
  const itemId = req.params.itemId;

  if (typeof itemId !== "string" || !/^[a-f\d]{24}$/i.test(itemId)) {
    throw new AppError(400, "Invalid cart item ID", "INVALID_CART_ITEM_ID");
  }

  const cart = await cartService.removeCartItem(
    getAuthenticatedUserId(req),
    itemId
  );

  res.status(200).json({
    success: true,
    message: "Item removed from cart successfully",
    data: { cart },
  });
}

export async function clearCartController(
  req: Request,
  res: Response
) {
  const cart = await cartService.clearCart(getAuthenticatedUserId(req));

  res.status(200).json({
    success: true,
    message: "Cart cleared successfully",
    data: { cart },
  });
}
