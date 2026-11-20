import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { listPaymentIssuesController, updatePaymentIssueController } from "./paymentIssue.controller.js";
const router = Router();
router.use(authenticate);
router.get("/", requirePermission("payment_issues.read"), listPaymentIssuesController);
router.patch("/:issueId", requirePermission("payment_issues.update"), updatePaymentIssueController);
export default router;
