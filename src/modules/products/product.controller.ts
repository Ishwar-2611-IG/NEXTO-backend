
import type { Request, Response } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { env } from "../../config/env.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";

import {
  createProduct,
  getProductBySlug,
  getProducts,
  updateProduct,
  deleteProduct,
  getAdminProducts,
  getEffectivePrice,
} from "./product.service.js";

import {
  createProductSchema,
  updateProductSchema,
  productListQuerySchema,
  adminProductListQuerySchema,
} from "./product.validation.js";

export const getAdminProductsController = asyncHandler(
  async (req: Request, res: Response) => {
    const query = adminProductListQuerySchema.parse(req.query);
    const result = await getAdminProducts(query);
    res.status(200).json({
      success: true,
      message: "Products retrieved successfully",
      data: {
        ...result,
        products: result.products.map((product) => ({
          ...product.toObject(),
          basePrice: product.price,
          price: getEffectivePrice(product),
        })),
      },
    });
  },
);

export const createProductController = asyncHandler(
  async (req: Request, res: Response) => {
    const parsed = createProductSchema.safeParse(req.body);

    if (!parsed.success) {
      throw new AppError(
        400,
        "Invalid product data",
        "VALIDATION_ERROR",
      );
    }

    const product = await createProduct(parsed.data);
    await recordAuditEvent({ actorUserId: req.auth?.userId, action: "product.created", entityType: "product", entityId: String(product._id), requestId: res.getHeader("x-request-id")?.toString(), ipAddress: req.ip });

    res.status(201).json({
      success: true,
      message: "Product created successfully",
      data: { product },
    });
  },
);

export const getProductsController = asyncHandler(
  async (req: Request, res: Response) => {
    const query = productListQuerySchema.parse(req.query);
    const { page, limit, search, category, size, color, sortBy, minPrice, maxPrice, newArrival } = query;

    const result = await getProducts({
      page,
      limit,
      ...(search   !== undefined ? { search }   : {}),
      ...(category !== undefined ? { category } : {}),
      ...(size     !== undefined ? { size }     : {}),
      ...(color    !== undefined ? { color }    : {}),
      ...(sortBy   !== undefined ? { sortBy }   : {}),
      ...(minPrice !== undefined ? { minPrice } : {}),
      ...(maxPrice !== undefined ? { maxPrice } : {}),
      ...(newArrival !== undefined ? { newArrival } : {}),
    });

    res.status(200).json({
      success: true,
      message: "Products retrieved successfully",
      data: {
        ...result,
        products: result.products.map((product) => ({ ...product.toObject(), basePrice: product.price, price: getEffectivePrice(product) })),
      },
    });
  },
);


export const getProductBySlugController = asyncHandler(
  async (req: Request, res: Response) => {
    const slug = req.params.slug;

    if (typeof slug !== "string" || !slug.trim()) {
      throw new AppError(
        400,
        "A valid product slug is required",
        "INVALID_SLUG",
      );
    }

    const product = await getProductBySlug(slug);

    const effectivePrice = getEffectivePrice(product);
    const productResponse = { ...product.toObject(), basePrice: product.price, price: effectivePrice };
    const seo = {
      title: product.metaTitle || product.name,
      description: product.metaDescription || product.description.slice(0, 320),
      image: product.ogImage || product.images[0]?.url || "",
      canonicalSlug: product.slug,
      ...(env.FRONTEND_BASE_URL ? { canonicalUrl: `${env.FRONTEND_BASE_URL.replace(/\/$/, "")}/products/${product.slug}` } : {}),
      structuredData: {
        "@context": "https://schema.org",
        "@type": "Product",
        name: product.name,
        description: product.description,
        sku: product.variants.map((variant) => variant.sku),
        image: (product.images ?? []).map((image) => image.url),
        offers: { "@type": "Offer", priceCurrency: "INR", price: (effectivePrice / 100).toFixed(2), availability: product.variants.some((variant) => variant.stock > 0) ? "https://schema.org/InStock" : "https://schema.org/OutOfStock", ...(env.FRONTEND_BASE_URL ? { url: `${env.FRONTEND_BASE_URL.replace(/\/$/, "")}/products/${product.slug}` } : {}) },
      },
    };
    res.status(200).json({
      success: true,
      message: "Product retrieved successfully",
      data: { product: productResponse, seo },
    });
  },
);

export const updateProductController = asyncHandler(
  async (req: Request, res: Response) => {
    const productId = req.params.id;

    if (typeof productId !== "string" || !productId.trim()) {
      throw new AppError(
        400,
        "A valid product ID is required",
        "INVALID_PRODUCT_ID",
      );
    }

    // PATCH accepts only the fields that need to change.
    const parsed = updateProductSchema.safeParse(req.body);

    if (!parsed.success) {
      throw new AppError(
        400,
        "Invalid product update data",
        "VALIDATION_ERROR",
      );
    }

    const product = await updateProduct(productId, parsed.data);
    await recordAuditEvent({ actorUserId: req.auth?.userId, action: "product.updated", entityType: "product", entityId: productId, requestId: res.getHeader("x-request-id")?.toString(), ipAddress: req.ip, metadata: { changedFields: Object.keys(parsed.data) } });

    res.status(200).json({
      success: true,
      message: "Product updated successfully",
      data: { product },
    });
  },
);

export const deleteProductController = asyncHandler(
  async (req: Request, res: Response) => {
    const productId = req.params.id;

    if (typeof productId !== "string" || !productId.trim()) {
      throw new AppError(
        400,
        "A valid product ID is required",
        "INVALID_PRODUCT_ID",
      );
    }

    const product = await deleteProduct(productId);
    await recordAuditEvent({ actorUserId: req.auth?.userId, action: "product.deactivated", entityType: "product", entityId: productId, requestId: res.getHeader("x-request-id")?.toString(), ipAddress: req.ip });

    res.status(200).json({
      success: true,
      message: "Product deactivated successfully",
      data: { product },
    });
  },
);
