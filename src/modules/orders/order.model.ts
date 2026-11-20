
import {
  Schema,
  model,
  Types,
  type InferSchemaType,
} from "mongoose";

// Keep order statuses in one place so the model, service,
// and validation schema can share the same allowed values.
export const ORDER_STATUSES = [
  "placed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

const shippingAddressSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    addressLine1: { type: String, required: true, trim: true },
    addressLine2: { type: String, trim: true, default: "" },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    postalCode: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const orderItemSchema = new Schema(
  {
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    productName: { type: String, required: true },
    slug: { type: String, required: true },
    sku: { type: String, required: true },
    size: { type: String, required: true },
    color: { type: String, required: true },
    imageUrl: { type: String, default: "" },
    weightGrams: { type: Number, min: 0, default: undefined },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const orderTimelineEntrySchema = new Schema(
  {
    type: { type: String, enum: ["status", "tracking"], required: true },
    status: { type: String, enum: [...ORDER_STATUSES], default: undefined },
    note: { type: String, trim: true, maxlength: 300, default: "" },
    actorUserId: { type: Schema.Types.ObjectId, ref: "User", default: undefined },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const orderSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    // Client-generated UUID persisted to make checkout retries safe.
    idempotencyKey: { type: String, trim: true, maxlength: 128, default: undefined },
    idempotencyRequestHash: { type: String, trim: true, maxlength: 64, default: undefined },

    items: {
      type: [orderItemSchema],
      required: true,
      validate: {
        validator: (items: unknown[]) => items.length > 0,
        message: "An order must contain at least one item",
      },
    },

    shippingAddress: {
      type: shippingAddressSchema,
      required: true,
    },

    subtotal: { type: Number, required: true, min: 0 },
    shippingFee: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    total: { type: Number, required: true, min: 0 },
    couponId: {
      type: Schema.Types.ObjectId,
      ref: "Coupon",
      default: undefined,
    },
    couponCode: { type: String, trim: true, uppercase: true, default: undefined },
    discount: { type: Number, required: true, min: 0, default: 0 },

    paymentMethod: {
      type: String,
      enum: ["cod", "razorpay"],
      required: true,
    },

    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed", "refunded"],
      default: "pending",
    },
    // COD cash collection is tracked separately from online provider payment state.
    codCollectionStatus: { type: String, enum: ["not_applicable", "pending", "collected", "remitted"], default: "not_applicable", required: true },

    paymentExpiresAt: {
      type: Date,
      default: undefined,
    },

    inventoryReleasedAt: {
      type: Date,
      default: undefined,
    },

    orderStatus: {
      type: String,
      enum: [...ORDER_STATUSES],
      default: "placed",
      required: true,
    },
    carrier: { type: String, trim: true, maxlength: 100, default: "" },
    trackingNumber: { type: String, trim: true, maxlength: 160, default: "" },
    timeline: { type: [orderTimelineEntrySchema], default: [] },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index(
  {
    "shippingAddress.fullName": "text",
    "shippingAddress.phone": "text",
    "shippingAddress.postalCode": "text",
    couponCode: "text",
    "items.productName": "text",
    "items.sku": "text",
  },
  { name: "order_admin_search" },
);
orderSchema.index(
  { userId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } }, name: "uniq_user_checkout_idempotency" },
);

export type OrderData = InferSchemaType<typeof orderSchema>;
export type OrderId = Types.ObjectId;

export const Order = model("Order", orderSchema);
