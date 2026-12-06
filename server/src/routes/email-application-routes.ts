import { Router } from "express";
import { requireAuthentication } from "../middleware/authentication.js";
import { generateEmailApplication, getEmailApplication, sendEmailApplication, updateEmailApplication } from "../controllers/email-application-controller.js";

export const emailApplicationRoutes = Router();
emailApplicationRoutes.use(requireAuthentication);
emailApplicationRoutes.get("/:jobId", getEmailApplication);
emailApplicationRoutes.post("/:jobId/generate", generateEmailApplication);
emailApplicationRoutes.put("/:jobId", updateEmailApplication);
emailApplicationRoutes.post("/:jobId/send", sendEmailApplication);
