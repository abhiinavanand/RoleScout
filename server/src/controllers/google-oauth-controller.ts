import type { RequestHandler, Response } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { prisma } from "../config/database.js";
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, AuthService } from "../services/auth-service.js";
import { GoogleOAuthService } from "../services/google-oauth-service.js";
import { oauthTokenEncryptionReady } from "../services/oauth-token-crypto.js";
import { UserRepository } from "../repositories/user-repository.js";
import { AppError } from "../utils/errors.js";

const service = new GoogleOAuthService();
const auth = new AuthService(new UserRepository(prisma));
const callbackSchema = z.object({ code: z.string().min(1).max(2000).optional(), state: z.string().min(1).max(200).optional(), error: z.string().max(100).optional() });
const stateCookie = (kind: "signin" | "gmail") => `rolescout_${kind}_oauth_state`;
const stateCookieOptions = (kind: "signin" | "gmail") => ({ httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax" as const, maxAge: 10 * 60 * 1000, path: kind === "signin" ? "/api/v1/auth/google/callback" : "/api/v1/gmail/callback" });
const clientRedirect = (path: string, code?: string) => new URL(`${path}${code ? `?oauth=${encodeURIComponent(code)}` : ""}`, env.CLIENT_URL).toString();
const signInConfigured = Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET && env.GOOGLE_OAUTH_REDIRECT_URI);
const gmailConfigured = Boolean(signInConfigured && env.GOOGLE_GMAIL_REDIRECT_URI && oauthTokenEncryptionReady());

async function authenticatedUserId(request: Parameters<RequestHandler>[0]): Promise<string> {
  const token = request.cookies?.[AUTH_COOKIE_NAME];
  if (!token) throw new AppError(401, "UNAUTHENTICATED", "Sign in before linking Google.");
  const session = auth.verifySessionToken(token);
  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user || user.sessionVersion !== session.sessionVersion) throw new AppError(401, "UNAUTHENTICATED", "Sign in before linking Google.");
  return user.id;
}

function clearStateCookie(response: Response, kind: "signin" | "gmail") {
  response.clearCookie(stateCookie(kind), { ...stateCookieOptions(kind), maxAge: undefined });
}

export const startGoogleSignIn: RequestHandler = async (_request, response, next) => {
  try {
    const flow = await service.start("signin", "login");
    response.cookie(stateCookie("signin"), flow.state, stateCookieOptions("signin"));
    response.redirect(flow.url);
  } catch (error) { next(error); }
};

export const getGoogleAuthStatus: RequestHandler = (_request, response) => {
  response.json({ success: true, data: { configured: signInConfigured } });
};

export const startGoogleLink: RequestHandler = async (request, response, next) => {
  try {
    const userId = await authenticatedUserId(request);
    const flow = await service.start("signin", "link", userId);
    response.cookie(stateCookie("signin"), flow.state, stateCookieOptions("signin"));
    response.redirect(flow.url);
  } catch (error) { next(error); }
};

export const completeGoogleSignIn: RequestHandler = async (request, response) => {
  try {
    const callback = callbackSchema.parse(request.query);
    const flow = await service.consume("signin", callback.state ?? "", request.cookies?.[stateCookie("signin")]);
    clearStateCookie(response, "signin");
    if (callback.error || !callback.code) return response.redirect(clientRedirect("/login", "cancelled"));
    if (flow.intent === "link" && flow.userId !== await authenticatedUserId(request)) throw new AppError(403, "OAUTH_ACCOUNT_MISMATCH", "Google authorization does not match your session.");
    const user = await service.completeSignIn(callback.code, flow);
    response.cookie(AUTH_COOKIE_NAME, auth.createSessionToken(user), AUTH_COOKIE_OPTIONS);
    return response.redirect(clientRedirect(flow.intent === "link" ? "/settings" : "/dashboard", "connected"));
  } catch (error) {
    clearStateCookie(response, "signin");
    const code = error instanceof AppError ? error.code : "google_auth_failed";
    return response.redirect(clientRedirect("/login", code));
  }
};

export const startGmailConnection: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Sign in before connecting Gmail.");
    if (!gmailConfigured) throw new AppError(503, "GMAIL_NOT_CONFIGURED", "Gmail authorization is not configured.");
    const flow = await service.start("gmail", "connect", request.user.id);
    response.cookie(stateCookie("gmail"), flow.state, stateCookieOptions("gmail"));
    response.redirect(flow.url);
  } catch (error) { next(error); }
};

export const completeGmailConnection: RequestHandler = async (request, response) => {
  try {
    const callback = callbackSchema.parse(request.query);
    const flow = await service.consume("gmail", callback.state ?? "", request.cookies?.[stateCookie("gmail")]);
    clearStateCookie(response, "gmail");
    if (callback.error || !callback.code) return response.redirect(clientRedirect("/settings", "cancelled"));
    const currentUserId = await authenticatedUserId(request);
    await service.completeGmail(callback.code, flow, currentUserId);
    return response.redirect(clientRedirect("/settings", "gmail_connected"));
  } catch (error) {
    clearStateCookie(response, "gmail");
    const code = error instanceof AppError ? error.code : "gmail_connection_failed";
    return response.redirect(clientRedirect("/settings", code));
  }
};

export const getGmailStatus: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const status = await service.gmailStatus(request.user.id);
    const identity = await prisma.googleIdentity.findUnique({ where: { userId: request.user.id }, select: { email: true } });
    response.json({ success: true, data: { gmail: status, google: { linked: Boolean(identity), email: identity?.email ?? null }, signInConfigured, gmailConfigured } });
  } catch (error) { next(error); }
};

export const disconnectGmail: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const revocationConfirmed = await service.disconnectGmail(request.user.id);
    response.json({ success: true, data: { disconnected: true, revocationConfirmed } });
  } catch (error) { next(error); }
};

export const disconnectGoogleIdentity: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const identity = await prisma.googleIdentity.findUnique({ where: { userId: request.user.id } });
    if (identity?.createdUser) throw new AppError(409, "PASSWORD_REQUIRED", "Set a password before unlinking Google.");
    await prisma.googleIdentity.deleteMany({ where: { userId: request.user.id } });
    response.json({ success: true, data: { disconnected: true } });
  } catch (error) { next(error); }
};
