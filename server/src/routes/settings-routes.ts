import { Router } from "express";
import { requireAuthentication } from "../middleware/authentication.js";
import { getIntegrationStatus } from "../controllers/settings-controller.js";

export const settingsRoutes = Router();
settingsRoutes.use(requireAuthentication);
settingsRoutes.get("/status", getIntegrationStatus);
