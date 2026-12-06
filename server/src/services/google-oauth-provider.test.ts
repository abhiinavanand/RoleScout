import { generateKeyPairSync } from "node:crypto";
import jwt from "jsonwebtoken";
import { describe, expect, it, vi } from "vitest";

vi.mock("../config/env.js", () => ({ env: {
  GOOGLE_OAUTH_CLIENT_ID: "client-id.apps.googleusercontent.com", GOOGLE_OAUTH_CLIENT_SECRET: "test-secret",
  GOOGLE_OAUTH_REDIRECT_URI: "http://localhost:4000/api/v1/auth/google/callback",
  GOOGLE_GMAIL_REDIRECT_URI: "http://localhost:4000/api/v1/gmail/callback",
} }));
import { GMAIL_SEND_SCOPE, GoogleOAuthProvider } from "./google-oauth-provider.js";

describe("Google OAuth provider", () => {
  it("separates sign-in scopes from Gmail send and uses state, nonce and PKCE", () => {
    const provider = new GoogleOAuthProvider();
    const signin = new URL(provider.authorizationUrl({ kind: "signin", state: "state", nonce: "nonce", challenge: "challenge" }));
    const gmail = new URL(provider.authorizationUrl({ kind: "gmail", state: "state", nonce: "nonce", challenge: "challenge" }));
    expect(signin.searchParams.get("scope")).toBe("openid email profile");
    expect(gmail.searchParams.get("scope")).toBe(`openid email ${GMAIL_SEND_SCOPE}`);
    expect(gmail.searchParams.get("access_type")).toBe("offline");
    expect(gmail.searchParams.get("code_challenge_method")).toBe("S256");
    expect(gmail.searchParams.get("state")).toBe("state");
    expect(gmail.searchParams.get("nonce")).toBe("nonce");
  });

  it("verifies signature, audience, issuer and nonce before accepting identity", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = publicKey.export({ format: "jwk" });
    const request = vi.fn(async () => Response.json({ keys: [{ ...jwk, kid: "kid-1", use: "sig" }] }));
    const provider = new GoogleOAuthProvider(request as typeof fetch);
    const token = jwt.sign({ sub: "subject", email: "ada@example.com", email_verified: true, nonce: "expected", name: "Ada" }, privateKey, { algorithm: "RS256", keyid: "kid-1", audience: "client-id.apps.googleusercontent.com", issuer: "https://accounts.google.com", expiresIn: "10m" });
    await expect(provider.verifyIdentity(token, "expected")).resolves.toMatchObject({ sub: "subject", email: "ada@example.com" });
    await expect(provider.verifyIdentity(token, "wrong")).rejects.toMatchObject({ code: "GOOGLE_IDENTITY_INVALID" });
  });

  it("reports revoked authorization without exposing token details", async () => {
    const request = vi.fn(async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
    await expect(new GoogleOAuthProvider(request as typeof fetch).refresh("expired-refresh-token")).rejects.toMatchObject({ code: "GOOGLE_AUTH_EXPIRED" });
  });
});
