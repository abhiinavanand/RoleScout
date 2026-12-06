import { describe, expect, it, vi } from "vitest";
import type { GoogleOAuthProvider } from "./google-oauth-provider.js";

const state = vi.hoisted(() => new Map<string, string>());
const account = vi.hoisted(() => ({ existingEmail: false, linkedUserId: "" }));
vi.mock("../config/database.js", () => ({ prisma: {
  googleIdentity: { findUnique: vi.fn(async () => null), upsert: vi.fn(async (input: { where: { userId: string } }) => { account.linkedUserId = input.where.userId; }) },
  user: { findUnique: vi.fn(async () => account.existingEmail ? { id: "existing-user" } : null), findUniqueOrThrow: vi.fn(async () => ({ id: "user-1" })) },
} }));
vi.mock("../config/redis.js", () => ({ redisClient: {
  isReady: true,
  set: vi.fn(async (key: string, value: string) => { state.set(key, value); return "OK"; }),
  getDel: vi.fn(async (key: string) => { const value = state.get(key) ?? null; state.delete(key); return value; }),
} }));
import { GoogleOAuthService } from "./google-oauth-service.js";

const provider = { authorizationUrl: vi.fn(() => "https://accounts.google.com/authorize") } as unknown as GoogleOAuthProvider;

describe("Google OAuth state", () => {
  it("requires matching cookie state and consumes it exactly once", async () => {
    const service = new GoogleOAuthService(provider);
    const started = await service.start("signin", "login");
    await expect(service.consume("signin", started.state, "wrong")).rejects.toMatchObject({ code: "OAUTH_STATE_INVALID" });
    const flow = await service.consume("signin", started.state, started.state);
    expect(flow).toMatchObject({ kind: "signin", intent: "login" });
    expect(flow.verifier).toBeTruthy();
    expect(flow.nonce).toBeTruthy();
    await expect(service.consume("signin", started.state, started.state)).rejects.toMatchObject({ code: "OAUTH_STATE_EXPIRED" });
  });
  it("binds Gmail connection to the authenticated user", async () => {
    const service = new GoogleOAuthService(provider);
    const started = await service.start("gmail", "connect", "user-1");
    await expect(service.consume("signin", started.state, started.state)).rejects.toMatchObject({ code: "OAUTH_STATE_INVALID" });
  });
  it("never silently links an existing password account by email", async () => {
    account.existingEmail = true;
    const identityProvider = { ...provider, exchangeCode: vi.fn(async () => ({ id_token: "signed-token" })), verifyIdentity: vi.fn(async () => ({ sub: "google-sub", email: "existing@example.com", email_verified: true, nonce: "nonce" })) } as unknown as GoogleOAuthProvider;
    const service = new GoogleOAuthService(identityProvider);
    const started = await service.start("signin", "login");
    const flow = await service.consume("signin", started.state, started.state);
    await expect(service.completeSignIn("code", flow)).rejects.toMatchObject({ code: "GOOGLE_LINK_REQUIRED" });
    account.existingEmail = false;
  });
  it("links Google only to the signed-in account named in the flow", async () => {
    const identityProvider = { ...provider, exchangeCode: vi.fn(async () => ({ id_token: "signed-token" })), verifyIdentity: vi.fn(async () => ({ sub: "google-sub", email: "linked@example.com", email_verified: true, nonce: "nonce" })) } as unknown as GoogleOAuthProvider;
    const service = new GoogleOAuthService(identityProvider);
    const started = await service.start("signin", "link", "user-1");
    const flow = await service.consume("signin", started.state, started.state);
    await service.completeSignIn("code", flow);
    expect(account.linkedUserId).toBe("user-1");
  });
});
