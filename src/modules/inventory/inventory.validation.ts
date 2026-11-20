import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);

export const inventoryListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(120).optional(),
  stock: z.enum(["all", "low", "out"]).default("all"),
}).strict();

export const inventoryLedgerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  productId: objectId.optional(),
  sku: z.string().trim().min(1).max(80).transform((value) => value.toUpperCase()).optional(),
}).strict();

export const adjustInventorySchema = z.object({
  productId: objectId,
  sku: z.string().trim().min(1).max(80).transform((value) => value.toUpperCase()),
  delta: z.number().int().safe().min(-100000).max(100000).refine((value) => value !== 0),
  reason: z.string().trim().min(3).max(300),
}).strict();

export const updateInventoryThresholdSchema = z.object({
  productId: objectId,
  sku: z.string().trim().min(1).max(80).transform((value) => value.toUpperCase()),
  lowStockThreshold: z.number().int().safe().min(0).max(100000),
}).strict();

export type InventoryListInput = z.infer<typeof inventoryListSchema>;
export type InventoryLedgerQuery = z.infer<typeof inventoryLedgerQuerySchema>;
