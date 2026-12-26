import { AppError } from "../../common/AppError.js";
import type { OrderData, OrderStatus } from "./order.model.js";

/** Online orders must be paid before fulfillment; COD follows its own collection workflow. */
export function assertOrderFulfillmentAllowed(
  paymentMethod: OrderData["paymentMethod"],
  paymentStatus: OrderData["paymentStatus"],
  nextStatus: OrderStatus,
): void {
  if (
    paymentMethod === "razorpay" &&
    ["processing", "shipped", "delivered"].includes(nextStatus) &&
    paymentStatus !== "paid"
  ) {
    throw AppError.conflict(
      "Online payment must be captured before advancing fulfillment",
      "ORDER_PAYMENT_REQUIRED",
    );
  }
}
