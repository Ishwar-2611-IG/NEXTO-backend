import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission } from "../../middleware/permissions.js";
import { uploadProductImage } from "./upload.middleware.js";
import { adminImageUploadController } from "./adminUpload.controller.js";

const router = Router();
router.post("/", authenticate, requirePermission("products.manage"), uploadProductImage, adminImageUploadController);
export default router;
