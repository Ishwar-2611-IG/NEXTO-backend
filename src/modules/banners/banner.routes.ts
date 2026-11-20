import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import {
  createBannerController,
  deleteBannerController,
  listAdminBannersController,
  listActiveBannersController,
  updateBannerController,
} from "./banner.controller.js";

export const publicBannerRoutes = Router();
publicBannerRoutes.get("/", listActiveBannersController);

const adminBannerRoutes = Router();
adminBannerRoutes.use(authenticate, authorize("admin"));
adminBannerRoutes.get("/", listAdminBannersController);
adminBannerRoutes.post("/", createBannerController);
adminBannerRoutes.put("/:id", updateBannerController);
adminBannerRoutes.delete("/:id", deleteBannerController);

export default adminBannerRoutes;
