import { Router } from "express";
import { z } from "zod";
import { requireAuthentication } from "../middleware/authentication.js";
import { LocationSearchService } from "../services/location-search-service.js";

export const locationRoutes = Router();
locationRoutes.use(requireAuthentication);
const querySchema = z.object({ q: z.string().trim().min(2).max(100) });
const locations = new LocationSearchService();
locationRoutes.get("/", async (request, response, next) => {
  try {
    const { q } = querySchema.parse(request.query);
    response.json({ success: true, data: await locations.search(q, request.user?.id) });
  } catch (error) { next(error); }
});
