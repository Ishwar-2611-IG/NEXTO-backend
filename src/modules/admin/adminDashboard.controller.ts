import { asyncHandler } from "../../common/asyncHandler.js";
import { getAdminDashboard } from "./adminDashboard.service.js";

export const adminDashboardController = asyncHandler(async (_req, res) => {
  res.status(200).json({ success: true, data: await getAdminDashboard() });
});
