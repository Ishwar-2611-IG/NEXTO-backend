import { Router } from "express";
import { getPublicStoreContentController } from "./storeContent.controller.js";

const router = Router();
router.get("/", getPublicStoreContentController);

export default router;
