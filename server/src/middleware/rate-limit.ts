import { rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";
import { RedisRateLimitStore } from "./redis-rate-limit-store.js";

function sharedStore(scope: string) {
  return env.NODE_ENV === "production" ? new RedisRateLimitStore(scope) : undefined;
}

export const apiRateLimit = rateLimit({
  store: sharedStore("api"),
  passOnStoreError: false,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many requests. Try again later." } },
});

export const loginRateLimit = rateLimit({
  store: sharedStore("login"),
  passOnStoreError: false,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.AUTH_RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many authentication attempts. Try again later." } },
});

export const registrationRateLimit = rateLimit({
  store: sharedStore("registration"),
  passOnStoreError: false,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.AUTH_RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many account creation attempts. Try again later." } },
});

export const oauthStartRateLimit = rateLimit({
  store: sharedStore("oauth"),
  passOnStoreError: false,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.AUTH_RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many Google sign-in attempts. Try again later." } },
});
