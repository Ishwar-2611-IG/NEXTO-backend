import { Router } from "express";
import { getHealthController } from "./health.controller.js";

const router = Router();

// Public endpoint for local checks and hosting-platform health probes.
router.get("/", getHealthController);

export default router;
