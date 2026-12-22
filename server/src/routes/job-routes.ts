import { Router } from "express";
import { requireAuthentication } from "../middleware/authentication.js";
import { cancelPendingSearches, cancelSearch, deleteSearch, getJob, getJobMatch, getProviderCapabilities, getSearchStatus, getSearchResults, listJobs, listSearches, prepareApplicationMaterials, searchJobs } from "../controllers/job-controller.js";

export const jobRoutes = Router();
jobRoutes.use(requireAuthentication);
jobRoutes.post("/search", searchJobs);
jobRoutes.get("/providers", getProviderCapabilities);
jobRoutes.get("/", listJobs);
jobRoutes.get("/:id/match", getJobMatch);
jobRoutes.post("/:id/application-materials", prepareApplicationMaterials);
jobRoutes.get("/:id", getJob);

export const searchRoutes = Router();
searchRoutes.use(requireAuthentication);
searchRoutes.get("/", listSearches);
searchRoutes.post("/cancel-pending", cancelPendingSearches);
searchRoutes.get("/:id/status", getSearchStatus);
searchRoutes.get("/:id/results", getSearchResults);
searchRoutes.post("/:id/cancel", cancelSearch);
searchRoutes.delete("/:id", deleteSearch);
