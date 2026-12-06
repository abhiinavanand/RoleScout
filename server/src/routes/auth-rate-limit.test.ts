import { afterAll, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import { env } from "../config/env.js";

vi.mock("../controllers/auth-controller.js", () => ({
  login: (request: express.Request, response: express.Response) => response.status(request.body.success ? 200 : 401).json({ success: Boolean(request.body.success) }),
  register: (_request: express.Request, response: express.Response) => response.status(201).json({ success: true }),
  logout: (_request: express.Request, response: express.Response) => response.json({ success: true }),
  me: (_request: express.Request, response: express.Response) => response.json({ success: true }),
  setPassword: (_request: express.Request, response: express.Response) => response.json({ success: true }),
}));
vi.mock("../controllers/google-oauth-controller.js", () => ({
  startGoogleSignIn: (_request: express.Request, response: express.Response) => response.redirect("https://accounts.google.com/"),
  getGoogleAuthStatus: (_request: express.Request, response: express.Response) => response.json({ success: true, data: { configured: true } }),
  startGoogleLink: (_request: express.Request, response: express.Response) => response.redirect("https://accounts.google.com/"),
  completeGoogleSignIn: (_request: express.Request, response: express.Response) => response.json({ success: true }),
  disconnectGoogleIdentity: (_request: express.Request, response: express.Response) => response.json({ success: true }),
}));
vi.mock("../middleware/authentication.js", () => ({ requireAuthentication: (_request: express.Request, _response: express.Response, next: express.NextFunction) => next() }));

import { authRoutes } from "./auth-routes.js";

const app = express();
app.use(express.json());
app.use("/auth", authRoutes);
let server: Server;
let baseUrl: string;

async function request(path: string, body?: object) {
  return fetch(`${baseUrl}${path}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { redirect: "manual" });
}

describe("authentication route rate limits", () => {
  it("counts failed password attempts but excludes successful logins and session/status requests", async () => {
    server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP address");
    baseUrl = `http://127.0.0.1:${address.port}`;

    expect((await request("/auth/login", { success: true })).status).toBe(200);
    expect((await request("/auth/login", { success: true })).status).toBe(200);
    for (let attempt = 0; attempt < env.AUTH_RATE_LIMIT_MAX_REQUESTS; attempt += 1) {
      expect((await request("/auth/login", { success: false })).status).toBe(401);
      expect((await request("/auth/me")).status).toBe(200);
      expect((await request("/auth/google/status")).status).toBe(200);
    }
    const blocked = await request("/auth/login", { success: false });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await request("/auth/google/start")).status).toBe(302);
    expect((await request("/auth/google/status")).status).toBe(200);
    for (let attempt = 1; attempt < env.AUTH_RATE_LIMIT_MAX_REQUESTS; attempt += 1) {
      expect((await request("/auth/google/start")).status).toBe(302);
    }
    const blockedOAuth = await request("/auth/google/start");
    expect(blockedOAuth.status).toBe(429);
    expect(Number(blockedOAuth.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await request("/auth/google/status")).status).toBe(200);
    expect((await request("/auth/register", {})).status).toBe(201);
  });
});

afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });
