import type { Request, Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { AppError } from "../../common/AppError.js";
import { Product } from "../products/product.model.js";
import { InventoryLedger } from "./inventoryLedger.model.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";
import { Order } from "../orders/order.model.js";
import {
  adjustInventorySchema,
  inventoryLedgerQuerySchema,
  inventoryListSchema,
  updateInventoryThresholdSchema,
} from "./inventory.validation.js";

interface InventoryRow {
  productId: mongoose.Types.ObjectId;
  productName: string;
  slug: string;
  sku: string;
  size: string;
  color: string;
  imageUrl: string;
  availableStock: number;
  reservedStock: number;
  lowStockThreshold: number;
  unitPricePaise: number;
}

export const listInventoryController = asyncHandler(async (req: Request, res: Response) => {
  const input = inventoryListSchema.parse(req.query);
  const skip = (input.page - 1) * input.limit;
  const match: Record<string, unknown> = {};
  if (input.search) {
    const escaped = input.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const expression = new RegExp(escaped, "i");
    match.$or = [{ name: expression }, { "variants.sku": expression }];
  }
  const stockMatch: Record<string, unknown> = {};
  if (input.stock === "low") {
    stockMatch.$expr = {
      $and: [
        { $gt: ["$variants.stock", 0] },
        { $lte: ["$variants.stock", { $ifNull: ["$variants.lowStockThreshold", 5] }] },
      ],
    };
  } else if (input.stock === "out") {
    stockMatch["variants.stock"] = 0;
  }

  const [result] = await Product.aggregate<{
    items: InventoryRow[];
    metadata: Array<{ total: number }>;
  }>([
    { $match: match },
    { $unwind: "$variants" },
    ...(Object.keys(stockMatch).length ? [{ $match: stockMatch }] : []),
    {
      $lookup: {
        from: Order.collection.name,
        let: { sku: "$variants.sku", productId: "$_id" },
        pipeline: [
          { $match: { orderStatus: { $in: ["placed", "processing", "shipped"] } } },
          { $unwind: "$items" },
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$items.sku", "$$sku"] },
                  { $eq: ["$items.productId", "$$productId"] },
                ],
              },
            },
          },
          { $group: { _id: null, quantity: { $sum: "$items.quantity" } } },
        ],
        as: "reservations",
      },
    },
    {
      $project: {
        _id: 0,
        productId: "$_id",
        productName: "$name",
        slug: 1,
        sku: "$variants.sku",
        size: "$variants.size",
        color: "$variants.color",
        imageUrl: {
          $ifNull: [
            { $arrayElemAt: ["$variants.images.url", 0] },
            { $arrayElemAt: ["$images.url", 0] },
          ],
        },
        availableStock: "$variants.stock",
        reservedStock: { $ifNull: [{ $arrayElemAt: ["$reservations.quantity", 0] }, 0] },
        lowStockThreshold: { $ifNull: ["$variants.lowStockThreshold", 5] },
        unitPricePaise: { $ifNull: ["$variants.pricePaise", "$price"] },
      },
    },
    { $sort: { productName: 1, sku: 1 } },
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: input.limit }],
        metadata: [{ $count: "total" }],
      },
    },
  ]).exec();
  const total = result?.metadata[0]?.total ?? 0;
  res.status(200).json({
    success: true,
    data: {
      items: result?.items ?? [],
      pagination: {
        page: input.page,
        limit: input.limit,
        total,
        totalPages: Math.ceil(total / input.limit),
      },
    },
  });
});

export const listInventoryLedgerController = asyncHandler(async (req: Request, res: Response) => {
  const input = inventoryLedgerQuerySchema.parse(req.query);
  const filter: Record<string, unknown> = {};
  if (input.productId) filter.productId = new mongoose.Types.ObjectId(input.productId);
  if (input.sku) filter.sku = input.sku;
  const skip = (input.page - 1) * input.limit;
  const [items, total] = await Promise.all([
    InventoryLedger.find(filter)
      .populate("productId", "name slug")
      .populate("actorUserId", "name email")
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(input.limit)
      .lean()
      .exec(),
    InventoryLedger.countDocuments(filter).exec(),
  ]);
  res.status(200).json({
    success: true,
    data: {
      items,
      pagination: {
        page: input.page,
        limit: input.limit,
        total,
        totalPages: Math.ceil(total / input.limit),
      },
    },
  });
});

export const adjustInventoryController = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth?.userId) throw AppError.unauthorized();
  const input = adjustInventorySchema.parse(req.body);
  const session = await mongoose.startSession();
  let ledgerId: mongoose.Types.ObjectId | undefined;
  try {
    await session.withTransaction(async () => {
      const product = await Product.findOne({ _id: input.productId, "variants.sku": input.sku }).session(session).exec();
      if (!product) throw AppError.notFound("Product variant not found", "VARIANT_NOT_FOUND");
      const variant = product.variants.find(v => v.sku.toUpperCase() === input.sku);
      if (!variant) throw AppError.notFound("Product variant not found", "VARIANT_NOT_FOUND");
      const before = variant.stock;
      const after = before + input.delta;
      if (!Number.isSafeInteger(after) || after < 0) throw AppError.conflict("Inventory adjustment would make stock negative", "INSUFFICIENT_STOCK");
      const result = await Product.updateOne({ _id: product._id, variants: { $elemMatch: { sku: input.sku, stock: before } } }, { $inc: { "variants.$.stock": input.delta } }, { session });
      if (result.modifiedCount !== 1) throw AppError.conflict("Stock changed concurrently; reload and retry", "INVENTORY_CONFLICT");
      const [ledger] = await InventoryLedger.create([{ productId: product._id, sku: input.sku, delta: input.delta, before, after, reason: input.reason, actorUserId: req.auth!.userId }], { session });
      ledgerId = ledger?._id;
    });
  } finally { await session.endSession(); }
  if (!ledgerId) throw new AppError(500, "Inventory adjustment was not recorded", "INVENTORY_LEDGER_FAILED");
  const ledger = await InventoryLedger.findById(ledgerId).lean().exec();
  await recordAuditEvent({ actorUserId: req.auth.userId, action: "inventory.adjusted", entityType: "inventory", entityId: `${input.productId}:${input.sku}`, requestId: res.getHeader("x-request-id")?.toString(), ipAddress: req.ip, metadata: { delta: input.delta, reason: input.reason } });
  res.status(201).json({ success: true, data: { ledger } });
});

export const updateInventoryThresholdController = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth?.userId) throw AppError.unauthorized();
  const input = updateInventoryThresholdSchema.parse(req.body);
  const result = await Product.updateOne(
    { _id: input.productId, "variants.sku": input.sku },
    { $set: { "variants.$.lowStockThreshold": input.lowStockThreshold } },
  ).exec();
  if (result.matchedCount !== 1) throw AppError.notFound("Product variant not found", "VARIANT_NOT_FOUND");
  await recordAuditEvent({
    actorUserId: req.auth.userId,
    action: "inventory.threshold_updated",
    entityType: "inventory",
    entityId: `${input.productId}:${input.sku}`,
    requestId: res.getHeader("x-request-id")?.toString(),
    ipAddress: req.ip,
    metadata: { lowStockThreshold: input.lowStockThreshold },
  });
  res.status(200).json({ success: true, message: "Low-stock threshold updated" });
});
