import { Router } from "express";

import { asyncHandler } from "../../common/asyncHandler.js";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";

import {
  createPaymentOrderController,
  verifyPaymentController,
  razorpayWebhookController,
} from "./payment.controller.js";

import {
  createPaymentSchema,
  verifyPaymentSchema,
} from "./payment.validation.js";

const router = Router();

// Razorpay server-to-server webhook.
// Keep this route before authenticate because Razorpay calls it directly.
// The webhook controller must verify the Razorpay signature using the raw body.
router.post(
  "/webhook",
  asyncHandler(razorpayWebhookController),
);

// Customer payment endpoints require authentication.
router.use(authenticate);

router.post(
  "/orders",
  validate({ body: createPaymentSchema }),
  asyncHandler(createPaymentOrderController),
);

// Keep the older storefront URL working while `/orders` remains canonical.
router.post(
  "/razorpay/create",
  validate({ body: createPaymentSchema }),
  asyncHandler(createPaymentOrderController),
);

router.post(
  "/verify",
  validate({ body: verifyPaymentSchema }),
  asyncHandler(verifyPaymentController),
);

router.post(
  "/razorpay/verify",
  validate({ body: verifyPaymentSchema }),
  asyncHandler(verifyPaymentController),
);

export default router;
