import { Router } from "express";
import { requireAuthentication } from "../middleware/authentication.js";
import { listRecommendations, markRecommendationViewed } from "../controllers/recommendation-controller.js";

export const recommendationRoutes = Router();
recommendationRoutes.use(requireAuthentication);
recommendationRoutes.get("/jobs", listRecommendations);
recommendationRoutes.post("/jobs/:id/view", markRecommendationViewed);
