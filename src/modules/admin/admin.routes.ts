import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { staffInviteRateLimiter } from "../../middleware/rateLimiter.js";
import { adminDashboardController } from "./adminDashboard.controller.js";
import {
  listAdminCustomersController,
  updateAdminCustomerRoleController,
  updateAdminCustomerStatusController,
  listAdminCustomerNotesController,
  createAdminCustomerNoteController,
  createStaffInviteController,
  listAdminStaffController,
} from "./adminCustomers.controller.js";
import {
  getAdminSettingsController,
  updateAdminSettingsController,
} from "./adminSettings.controller.js";
import {
  getAdminStoreContentController,
  updateAdminStoreContentController,
} from "./storeContent.controller.js";

const router = Router();
router.use(authenticate, authorize("admin"));
router.get("/dashboard", adminDashboardController);
router.get("/settings", getAdminSettingsController);
router.get("/settings/:tab", getAdminSettingsController);
router.patch("/settings/:tab", updateAdminSettingsController);
router.get("/content", getAdminStoreContentController);
router.patch("/content", updateAdminStoreContentController);
router.get("/customers", listAdminCustomersController);
router.get("/staff", listAdminStaffController);
router.post("/staff-invitations", staffInviteRateLimiter, createStaffInviteController);
router.patch("/customers/:id/status", updateAdminCustomerStatusController);
router.patch("/customers/:id/role", updateAdminCustomerRoleController);
router.get("/customers/:id/notes", listAdminCustomerNotesController);
router.post("/customers/:id/notes", createAdminCustomerNoteController);
export default router;
