import { Router } from "express";
import { login, logout, me, register, setPassword } from "../controllers/auth-controller.js";
import { completeGoogleSignIn, disconnectGoogleIdentity, getGoogleAuthStatus, startGoogleLink, startGoogleSignIn } from "../controllers/google-oauth-controller.js";
import { requireAuthentication } from "../middleware/authentication.js";
import { loginRateLimit, oauthStartRateLimit, registrationRateLimit } from "../middleware/rate-limit.js";

export const authRoutes = Router();
authRoutes.post("/register", registrationRateLimit, register);
authRoutes.post("/login", loginRateLimit, login);
authRoutes.post("/logout", logout);
authRoutes.get("/me", requireAuthentication, me);
authRoutes.post("/password", requireAuthentication, setPassword);
authRoutes.get("/google/start", oauthStartRateLimit, startGoogleSignIn);
authRoutes.get("/google/status", getGoogleAuthStatus);
authRoutes.get("/google/link", requireAuthentication, oauthStartRateLimit, startGoogleLink);
authRoutes.get("/google/callback", completeGoogleSignIn);
authRoutes.delete("/google/link", requireAuthentication, disconnectGoogleIdentity);
