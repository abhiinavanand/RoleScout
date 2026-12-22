import { Router } from "express";
import { requireAuthentication } from "../middleware/authentication.js";
import { getIntegrationStatus } from "../controllers/settings-controller.js";
import { discoveryScheduleController } from "../controllers/discovery-schedule-controller.js";

export const settingsRoutes = Router();
settingsRoutes.use(requireAuthentication);
settingsRoutes.get("/status", getIntegrationStatus);
settingsRoutes.get("/discovery", discoveryScheduleController.get);
settingsRoutes.put("/discovery", discoveryScheduleController.save);
settingsRoutes.post("/discovery/run", discoveryScheduleController.run);
