import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import {
  adjustInventoryController,
  listInventoryController,
  listInventoryLedgerController,
  updateInventoryThresholdController,
} from "./inventory.controller.js";
const router = Router();
router.get("/", authenticate, requirePermission("inventory.read"), listInventoryController);
router.get("/ledger", authenticate, requirePermission("inventory.read"), listInventoryLedgerController);
router.patch("/threshold", authenticate, requirePermission("inventory.adjust"), updateInventoryThresholdController);
router.post("/adjust", authenticate, requirePermission("inventory.adjust"), adjustInventoryController);
export default router;
