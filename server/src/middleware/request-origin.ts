import type { RequestHandler } from "express";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

// Cookie-authenticated writes must originate from the configured application.
// This also protects login and multipart uploads from cross-site forms.
export function isAllowedRequestOrigin(method: string, origin: string | undefined, clientUrl: string): boolean {
  if (safeMethods.has(method.toUpperCase())) return true;
  if (!origin) return false;
  return origin === new URL(clientUrl).origin;
}

export const requireRequestOrigin: RequestHandler = (request, _response, next) => {
  if (env.NODE_ENV === "production" && !isAllowedRequestOrigin(request.method, request.get("origin"), env.CLIENT_URL)) {
    next(new AppError(403, "REQUEST_ORIGIN_INVALID", "This request origin is not allowed."));
    return;
  }
  next();
};
