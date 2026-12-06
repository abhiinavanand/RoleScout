import { Router } from "express";
import multer from "multer";
import { requireAuthentication } from "../middleware/authentication.js";
import { deleteResume, getProfile, getProfileSearchPlan, getResume, getResumeAnalysis, getResumeStatus, listResumes, reparseProfile, resumeUploadLimit, startProfileDiscovery, updateProfile, uploadResume } from "../controllers/resume-controller.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: resumeUploadLimit, files: 1 },
});

export const resumeRoutes = Router();
resumeRoutes.use(requireAuthentication);
resumeRoutes.post("/", upload.single("resume"), uploadResume);
resumeRoutes.get("/", listResumes);
resumeRoutes.get("/:id", getResume);
resumeRoutes.get("/:id/status", getResumeStatus);
resumeRoutes.get("/:id/analysis", getResumeAnalysis);
resumeRoutes.delete("/:id", deleteResume);

export const profileRoutes = Router();
profileRoutes.use(requireAuthentication);
profileRoutes.get("/", getProfile);
profileRoutes.put("/", updateProfile);
profileRoutes.post("/reparse", reparseProfile);
profileRoutes.get("/search-plan", getProfileSearchPlan);
profileRoutes.post("/discover", startProfileDiscovery);
