
import { Router } from "express";
import { asyncHandler } from "../../common/asyncHandler.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { validate } from "../../middleware/validate.js";

import {
  createOrderSchema,
  adminOrderListSchema,
  updateOrderStatusSchema,
} from "./order.validation.js";

import {
  createOrderController,
  getCheckoutPaymentMethodsController,
  getMyOrdersController,
  getMyOrderByIdController,
  getAdminOrdersController,
  getAdminOrderByIdController,
  updateOrderStatusController,
  updateOrderTrackingController,
} from "./order.controller.js";

const router = Router();

// Every order endpoint requires a logged-in user.
router.use(authenticate);

// Admin routes must come before "/:orderId".
router.get(
  "/admin",
  requirePermission("orders.read"),
  validate({ query: adminOrderListSchema }),
  asyncHandler(getAdminOrdersController),
);

router.get(
  "/admin/:orderId",
  requirePermission("orders.read"),
  asyncHandler(getAdminOrderByIdController),
);

router.patch(
  "/admin/:orderId/status",
  requirePermission("orders.update"),
  validate({ body: updateOrderStatusSchema }),
  asyncHandler(updateOrderStatusController),
);

router.patch(
  "/admin/:orderId/tracking",
  requirePermission("orders.update"),
  asyncHandler(updateOrderTrackingController),
);

// Customer routes.
router.get("/checkout/payment-methods", requirePermission("orders.create"), asyncHandler(getCheckoutPaymentMethodsController));
router.post(
  "/",
  validate({ body: createOrderSchema }),
  asyncHandler(createOrderController),
);

// Compatibility alias used by the storefront's order history page.
router.get(
  "/my-orders",
  asyncHandler(getMyOrdersController),
);

router.get(
  "/",
  asyncHandler(getMyOrdersController),
);

router.get(
  "/:orderId",
  asyncHandler(getMyOrderByIdController),
);

export default router;
