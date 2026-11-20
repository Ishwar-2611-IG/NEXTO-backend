import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { listAuditLogsController } from "./auditLog.controller.js";
const router = Router();
router.use(authenticate, requirePermission("audit.read"));
router.get("/", listAuditLogsController);
export default router;
