import { Router } from "express";
import { requireAuthentication } from "../middleware/authentication.js";
import { completeGmailConnection, disconnectGmail, getGmailStatus, startGmailConnection } from "../controllers/google-oauth-controller.js";

export const gmailRoutes = Router();
gmailRoutes.get("/callback", completeGmailConnection);
gmailRoutes.use(requireAuthentication);
gmailRoutes.get("/status", getGmailStatus);
gmailRoutes.get("/connect", startGmailConnection);
gmailRoutes.delete("/connection", disconnectGmail);
