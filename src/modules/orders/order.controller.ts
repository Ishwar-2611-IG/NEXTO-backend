import { getCheckoutPolicy } from "../admin/adminSettings.service.js";

import type { Request, Response } from "express";
import { AppError } from "../../common/AppError.js";
import { recordAuditEvent } from "../audit/auditLog.service.js";
import * as orderService from "./order.service.js";
import {
  adminOrderListSchema,
  myOrderListSchema,
  updateOrderStatusSchema,
  updateOrderTrackingSchema,
} from "./order.validation.js";

function getAuthenticatedUserId(req: Request): string {
  const userId = req.auth?.userId;

  if (!userId) {
    throw new AppError(
      401,
      "Authentication required",
      "UNAUTHORIZED",
    );
  }

  return userId;
}

function getOrderId(req: Request): string {
  const orderId = req.params.orderId;

  if (
    typeof orderId !== "string" ||
    !/^[a-f\d]{24}$/i.test(orderId)
  ) {
    throw AppError.badRequest(
      "Invalid order ID",
      "INVALID_ORDER_ID",
    );
  }

  return orderId;
}

export async function createOrderController(
  req: Request,
  res: Response,
) {
  const idempotencyKey = req.header("Idempotency-Key");
  if (!idempotencyKey) {
    throw AppError.badRequest("Send a unique Idempotency-Key UUID for checkout retries", "IDEMPOTENCY_KEY_REQUIRED");
  }
  const order = await orderService.createOrder(
    getAuthenticatedUserId(req),
    req.body,
    idempotencyKey,
  );

  res.status(201).json({
    success: true,
    message: "Order placed successfully",
    data: { order },
  });
}

export async function getMyOrdersController(
  req: Request,
  res: Response,
) {
  const input = myOrderListSchema.parse(req.query);
  const result = await orderService.getMyOrders(
    getAuthenticatedUserId(req),
    input.page,
    input.limit,
  );

  res.status(200).json({
    success: true,
    message: "Orders retrieved successfully",
    data: result,
  });
}

export async function getMyOrderByIdController(
  req: Request,
  res: Response,
) {
  const order = await orderService.getMyOrderById(
    getAuthenticatedUserId(req),
    getOrderId(req),
  );

  res.status(200).json({
    success: true,
    message: "Order retrieved successfully",
    data: { order },
  });
}

export async function getAdminOrdersController(
  req: Request,
  res: Response,
) {
  const input = adminOrderListSchema.parse(req.query);
  const result = await orderService.getAllOrders(input);

  res.status(200).json({
    success: true,
    message: "Orders retrieved successfully",
    data: result,
  });
}

export async function getAdminOrderByIdController(
  req: Request,
  res: Response,
) {
  const order = await orderService.getAdminOrderById(
    getOrderId(req),
  );

  res.status(200).json({
    success: true,
    message: "Order retrieved successfully",
    data: { order },
  });
}

export async function updateOrderStatusController(
  req: Request,
  res: Response,
) {
  const input = updateOrderStatusSchema.parse(req.body);

  const orderId = getOrderId(req);
  const order = await orderService.updateOrderStatus(
    orderId,
    input,
    getAuthenticatedUserId(req),
  );
  await recordAuditEvent({ actorUserId: req.auth?.userId, action: "order.status_updated", entityType: "order", entityId: orderId, requestId: res.getHeader("x-request-id")?.toString(), ipAddress: req.ip, metadata: { status: input.status } });

  res.status(200).json({
    success: true,
    message: "Order status updated successfully",
    data: { order },
  });
}

export async function updateOrderTrackingController(
  req: Request,
  res: Response,
) {
  const input = updateOrderTrackingSchema.parse(req.body);
  const orderId = getOrderId(req);
  const order = await orderService.updateOrderTracking(
    orderId,
    input,
    getAuthenticatedUserId(req),
  );
  await recordAuditEvent({
    actorUserId: req.auth?.userId,
    action: "order.tracking_updated",
    entityType: "order",
    entityId: orderId,
    requestId: res.getHeader("x-request-id")?.toString(),
    ipAddress: req.ip,
    metadata: { carrier: input.carrier, trackingNumber: input.trackingNumber },
  });
  res.status(200).json({
    success: true,
    message: "Order tracking updated successfully",
    data: { order },
  });
}

export async function getCheckoutPaymentMethodsController(_req: Request, res: Response) {
  const { paymentMethods } = await getCheckoutPolicy();
  res.status(200).json({ success: true, data: { paymentMethods } });
}
