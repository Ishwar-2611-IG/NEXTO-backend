
import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import { AppError } from "../../common/AppError.js";
import * as paymentService from "./payment.service.js";
import type {
  CreatePaymentInput,
  VerifyPaymentInput,
} from "./payment.validation.js";

function getUserId(req: Request): string {
  const userId = req.auth?.userId;

  if (!userId) {
    throw AppError.unauthorized();
  }

  return userId;
}

export async function createPaymentOrderController(
  req: Request,
  res: Response,
) {
  const result = await paymentService.createRazorpayOrder(
    getUserId(req),
    req.body as CreatePaymentInput,
  );

  res.status(201).json({
    success: true,
    message: "Payment order created",
    data: result,
  });
}

export async function verifyPaymentController(
  req: Request,
  res: Response,
) {
  const result = await paymentService.verifyRazorpayPayment(
    getUserId(req),
    req.body as VerifyPaymentInput,
  );

  res.status(200).json({
    success: true,
    message: "Payment verification completed",
    data: result,
  });
}

export async function razorpayWebhookController(
  req: Request,
  res: Response,
) {
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  const signature = req.get("x-razorpay-signature");

  if (!rawBody || !signature) {
    throw AppError.badRequest(
      "Missing webhook body or signature",
      "INVALID_WEBHOOK_REQUEST",
    );
  }

  const eventId =
    req.get("x-razorpay-event-id") ??
    createHash("sha256").update(rawBody).digest("hex");

  const result = await paymentService.processRazorpayWebhook(
    rawBody,
    signature,
    eventId,
  );

  res.status(200).json({
    success: true,
    message: "Webhook received",
    data: result,
  });
}
