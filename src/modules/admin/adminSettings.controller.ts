import { asyncHandler } from "../../common/asyncHandler.js";
import { getAdminSettings, updateAdminSettings } from "./adminSettings.service.js";

export const getAdminSettingsController = asyncHandler(async (req, res) => {
  const tab = typeof req.params.tab === "string" ? req.params.tab : undefined;
  res.status(200).json({ success: true, data: await getAdminSettings(tab) });
});

export const updateAdminSettingsController = asyncHandler(async (req, res) => {
  const tab = typeof req.params.tab === "string" ? req.params.tab : "";
  res.status(200).json({ success: true, data: await updateAdminSettings(tab, req.body) });
});
