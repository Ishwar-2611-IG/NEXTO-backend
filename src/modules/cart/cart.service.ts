
import { Types } from "mongoose";
import { AppError } from "../../common/AppError.js";
import { Product } from "../products/product.model.js";
import { storefrontAvailability } from "../products/product.service.js";
import { Cart } from "./cart.model.js";
import type {
  AddCartItemInput,
  UpdateCartItemInput,
} from "./cart.validation.js";

async function getOrCreateCart(userId: string) {
  return Cart.findOneAndUpdate(
    { userId: new Types.ObjectId(userId) },
    { $setOnInsert: { items: [] } },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
    }
  ).exec();
}

async function getPopulatedCart(userId: string) {
  const cart = await getOrCreateCart(userId);

  await cart.populate({
    path: "items.productId",
    select: "name slug price salePricePaise saleStartsAt saleEndsAt compareAtPrice images variants isActive",
  });

  return cart;
}

async function getAvailableVariant(productId: string, sku: string) {
  const product = await Product.findOne({
    _id: productId,
    ...storefrontAvailability(),
  }).exec();

  if (!product) {
    throw new AppError(
      404,
      "Product not found or inactive",
      "PRODUCT_NOT_FOUND"
    );
  }

  const variant = product.variants.find(
    (item) => item.sku.toUpperCase() === sku.trim().toUpperCase()
  );

  if (!variant) {
    throw new AppError(
      400,
      "The selected product variant does not exist",
      "VARIANT_NOT_FOUND"
    );
  }

  return { product, variant };
}

export async function getCart(userId: string) {
  return getPopulatedCart(userId);
}

export async function addCartItem(
  userId: string,
  input: AddCartItemInput
) {
  const { product, variant } = await getAvailableVariant(
    input.productId,
    input.sku
  );

  const cart = await getOrCreateCart(userId);

  const existingItem = cart.items.find(
    (item) =>
      item.productId.toString() === product._id.toString() &&
      item.sku.toUpperCase() === variant.sku.toUpperCase()
  );

  const requestedQuantity =
    (existingItem?.quantity ?? 0) + input.quantity;

  if (requestedQuantity > variant.stock) {
    throw new AppError(
      409,
      `Only ${variant.stock} units are currently available`,
      "INSUFFICIENT_STOCK"
    );
  }

  if (existingItem) {
    existingItem.quantity = requestedQuantity;
  } else {
    cart.items.push({
      productId: product._id,
      sku: variant.sku,
      quantity: input.quantity,
    });
  }

  await cart.save();

  return getPopulatedCart(userId);
}

export async function updateCartItem(
  userId: string,
  itemId: string,
  input: UpdateCartItemInput
) {
  const cart = await getOrCreateCart(userId);

  const item = cart.items.find(
    (entry) => entry._id.toString() === itemId
  );

  if (!item) {
    throw new AppError(404, "Cart item not found", "CART_ITEM_NOT_FOUND");
  }

  const { variant } = await getAvailableVariant(
    item.productId.toString(),
    item.sku
  );

  if (input.quantity > variant.stock) {
    throw new AppError(
      409,
      `Only ${variant.stock} units are currently available`,
      "INSUFFICIENT_STOCK"
    );
  }

  item.quantity = input.quantity;
  await cart.save();

  return getPopulatedCart(userId);
}

export async function removeCartItem(userId: string, itemId: string) {
  const cart = await getOrCreateCart(userId);
  const item = cart.items.find(
    (entry) => entry._id.toString() === itemId
  );

  if (!item) {
    throw new AppError(404, "Cart item not found", "CART_ITEM_NOT_FOUND");
  }

  cart.items.pull({ _id: itemId });
  await cart.save();

  return getPopulatedCart(userId);
}

export async function clearCart(userId: string) {
  const cart = await getOrCreateCart(userId);

  cart.items.splice(0, cart.items.length);
  await cart.save();

  return getPopulatedCart(userId);
}
