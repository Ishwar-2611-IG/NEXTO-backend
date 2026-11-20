import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { createRefundController } from "./refund.controller.js";
const router = Router();
router.use(authenticate, requirePermission("refunds.create"));
router.post("/", createRefundController);
export default router;
