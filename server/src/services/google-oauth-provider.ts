import { createPublicKey } from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(),
  id_token: z.string().min(1).optional(),
  scope: z.string().optional(),
  token_type: z.literal("Bearer"),
});
export type GoogleTokens = z.infer<typeof tokenSchema>;
const identitySchema = z.object({
  sub: z.string().min(1), email: z.email(), email_verified: z.union([z.boolean(), z.literal("true")]),
  name: z.string().optional(), nonce: z.string().min(1),
});
export type GoogleIdentityClaims = z.infer<typeof identitySchema>;
const jwksSchema = z.object({ keys: z.array(z.object({ kid: z.string(), kty: z.literal("RSA"), n: z.string(), e: z.string(), use: z.string().optional() })) });

function configuredClient() {
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) {
    throw new AppError(503, "GOOGLE_OAUTH_NOT_CONFIGURED", "Google OAuth is not configured.");
  }
  return { id: env.GOOGLE_OAUTH_CLIENT_ID, secret: env.GOOGLE_OAUTH_CLIENT_SECRET };
}

export class GoogleOAuthProvider {
  constructor(private readonly request: typeof fetch = fetch) {}

  authorizationUrl(input: { kind: "signin" | "gmail"; state: string; nonce: string; challenge: string }): string {
    const client = configuredClient();
    const redirectUri = input.kind === "signin" ? env.GOOGLE_OAUTH_REDIRECT_URI : env.GOOGLE_GMAIL_REDIRECT_URI;
    if (!redirectUri) throw new AppError(503, "GOOGLE_OAUTH_NOT_CONFIGURED", "Google OAuth redirect URI is not configured.");
    const redirect = new URL(redirectUri);
    if (redirect.protocol !== "https:" && !(env.NODE_ENV !== "production" && redirect.protocol === "http:" && ["localhost", "127.0.0.1"].includes(redirect.hostname))) {
      throw new AppError(503, "GOOGLE_OAUTH_NOT_CONFIGURED", "Google OAuth requires a secure redirect URI.");
    }
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    const scope = input.kind === "gmail" ? `openid email ${GMAIL_SEND_SCOPE}` : "openid email profile";
    url.search = new URLSearchParams({ client_id: client.id, redirect_uri: redirectUri, response_type: "code", scope, state: input.state, nonce: input.nonce, code_challenge: input.challenge, code_challenge_method: "S256", access_type: input.kind === "gmail" ? "offline" : "online", ...(input.kind === "gmail" ? { prompt: "consent" } : {}) }).toString();
    return url.toString();
  }

  async exchangeCode(kind: "signin" | "gmail", code: string, verifier: string): Promise<GoogleTokens> {
    const client = configuredClient();
    const redirectUri = kind === "signin" ? env.GOOGLE_OAUTH_REDIRECT_URI : env.GOOGLE_GMAIL_REDIRECT_URI;
    if (!redirectUri) throw new AppError(503, "GOOGLE_OAUTH_NOT_CONFIGURED", "Google OAuth redirect URI is not configured.");
    return this.tokenRequest(new URLSearchParams({ code, client_id: client.id, client_secret: client.secret, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier }));
  }

  async refresh(refreshToken: string): Promise<GoogleTokens> {
    const client = configuredClient();
    return this.tokenRequest(new URLSearchParams({ refresh_token: refreshToken, client_id: client.id, client_secret: client.secret, grant_type: "refresh_token" }));
  }

  async revoke(token: string): Promise<void> {
    const response = await this.request("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }), signal: AbortSignal.timeout(10000) });
    if (!response.ok && response.status !== 400) throw new AppError(502, "GOOGLE_REVOKE_FAILED", "Google did not confirm token revocation.");
    await response.body?.cancel();
  }

  async verifyIdentity(idToken: string | undefined, nonce: string): Promise<GoogleIdentityClaims> {
    if (!idToken) throw new AppError(502, "GOOGLE_IDENTITY_MISSING", "Google did not return an identity token.");
    const decoded = jwt.decode(idToken, { complete: true });
    if (!decoded || typeof decoded === "string" || decoded.header.alg !== "RS256" || !decoded.header.kid) {
      throw new AppError(401, "GOOGLE_IDENTITY_INVALID", "Google identity could not be verified.");
    }
    const keysResponse = await this.request("https://www.googleapis.com/oauth2/v3/certs", { signal: AbortSignal.timeout(10000) });
    if (!keysResponse.ok) throw new AppError(502, "GOOGLE_KEYS_UNAVAILABLE", "Google identity keys are unavailable.");
    const keys = jwksSchema.parse(await keysResponse.json()).keys;
    const jwk = keys.find((key) => key.kid === decoded.header.kid);
    if (!jwk) throw new AppError(401, "GOOGLE_IDENTITY_INVALID", "Google identity could not be verified.");
    try {
      const key = createPublicKey({ key: jwk, format: "jwk" });
      const claims = jwt.verify(idToken, key, { algorithms: ["RS256"], audience: configuredClient().id, issuer: ["https://accounts.google.com", "accounts.google.com"] });
      const identity = identitySchema.parse(claims);
      if (identity.nonce !== nonce || identity.email_verified === false) throw new Error("Invalid Google identity claims.");
      return identity;
    } catch {
      throw new AppError(401, "GOOGLE_IDENTITY_INVALID", "Google identity could not be verified.");
    }
  }

  private async tokenRequest(body: URLSearchParams): Promise<GoogleTokens> {
    const response = await this.request("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(15000) });
    if (!response.ok) {
      const error: unknown = await response.json().catch(() => null);
      const status = z.object({ error: z.string().optional() }).safeParse(error);
      const code = status.success ? status.data.error : null;
      if (code === "invalid_grant") throw new AppError(401, "GOOGLE_AUTH_EXPIRED", "Google authorization has expired or was revoked. Connect again.");
      throw new AppError(502, "GOOGLE_TOKEN_FAILED", "Google authorization could not be completed.");
    }
    return tokenSchema.parse(await response.json());
  }
}
