import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../config/database.js";
import { redisClient } from "../config/redis.js";
import { AppError } from "../utils/errors.js";
import { decryptOAuthToken, encryptOAuthToken } from "./oauth-token-crypto.js";
import { GMAIL_SEND_SCOPE, GoogleOAuthProvider } from "./google-oauth-provider.js";

const flowSchema = z.object({ kind: z.enum(["signin", "gmail"]), intent: z.enum(["login", "link", "connect"]), userId: z.string().optional(), verifier: z.string(), nonce: z.string() });
type OAuthFlow = z.infer<typeof flowSchema>;
const stateKey = (state: string) => `rolescout:oauth:state:${state}`;

export class GoogleOAuthService {
  constructor(private readonly provider = new GoogleOAuthProvider()) {}

  async start(kind: "signin" | "gmail", intent: OAuthFlow["intent"], userId?: string): Promise<{ url: string; state: string }> {
    if (!redisClient.isReady) throw new AppError(503, "OAUTH_UNAVAILABLE", "OAuth state storage is unavailable.");
    if ((intent === "link" || intent === "connect") && !userId) throw new AppError(401, "UNAUTHENTICATED", "Sign in before connecting Google.");
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const nonce = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const url = this.provider.authorizationUrl({ kind, state, nonce, challenge });
    await redisClient.set(stateKey(state), JSON.stringify({ kind, intent, userId, verifier, nonce }), { EX: 600, NX: true });
    return { url, state };
  }

  async consume(kind: "signin" | "gmail", state: string, cookieState: string | undefined): Promise<OAuthFlow> {
    if (!cookieState || !state || state.length !== cookieState.length || !timingSafeEqual(Buffer.from(state), Buffer.from(cookieState))) {
      throw new AppError(400, "OAUTH_STATE_INVALID", "Google authorization state is invalid. Please try again.");
    }
    if (!redisClient.isReady) throw new AppError(503, "OAUTH_UNAVAILABLE", "OAuth state storage is unavailable.");
    const value = await redisClient.getDel(stateKey(state));
    if (!value) throw new AppError(400, "OAUTH_STATE_EXPIRED", "Google authorization expired. Please try again.");
    const flow = flowSchema.parse(JSON.parse(value) as unknown);
    if (flow.kind !== kind) throw new AppError(400, "OAUTH_STATE_INVALID", "Google authorization state is invalid.");
    return flow;
  }

  async completeSignIn(code: string, flow: OAuthFlow) {
    const tokens = await this.provider.exchangeCode("signin", code, flow.verifier);
    const identity = await this.provider.verifyIdentity(tokens.id_token, flow.nonce);
    const existingIdentity = await prisma.googleIdentity.findUnique({ where: { googleSubject: identity.sub }, include: { user: true } });
    if (flow.intent === "link") {
      if (!flow.userId) throw new AppError(401, "UNAUTHENTICATED", "Sign in before linking Google.");
      if (existingIdentity && existingIdentity.userId !== flow.userId) throw new AppError(409, "GOOGLE_ACCOUNT_IN_USE", "This Google account is linked to another RoleScout account.");
      const linked = await prisma.googleIdentity.findUnique({ where: { userId: flow.userId } });
      if (linked && linked.googleSubject !== identity.sub) throw new AppError(409, "GOOGLE_ACCOUNT_ALREADY_LINKED", "Disconnect the existing Google account first.");
      await prisma.googleIdentity.upsert({ where: { userId: flow.userId }, create: { userId: flow.userId, googleSubject: identity.sub, email: identity.email.toLowerCase() }, update: { email: identity.email.toLowerCase() } });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: flow.userId } });
      return user;
    }
    if (existingIdentity) return existingIdentity.user;
    const email = identity.email.toLowerCase();
    if (await prisma.user.findUnique({ where: { email } })) {
      throw new AppError(409, "GOOGLE_LINK_REQUIRED", "Sign in with your existing password, then link Google in Settings.");
    }
    const passwordHash = await bcrypt.hash(randomBytes(48).toString("base64url"), 12);
    try {
      return await prisma.user.create({ data: { name: identity.name?.trim() || email.split("@")[0], email, passwordHash, googleIdentity: { create: { googleSubject: identity.sub, email, createdUser: true } } } });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") throw new AppError(409, "GOOGLE_LINK_REQUIRED", "This account already exists. Sign in and link Google in Settings.");
      throw error;
    }
  }

  async completeGmail(code: string, flow: OAuthFlow, currentUserId: string) {
    if (flow.intent !== "connect" || !flow.userId || flow.userId !== currentUserId) throw new AppError(403, "OAUTH_ACCOUNT_MISMATCH", "Google authorization does not match your session.");
    const tokens = await this.provider.exchangeCode("gmail", code, flow.verifier);
    const identity = await this.provider.verifyIdentity(tokens.id_token, flow.nonce);
    if (!tokens.scope?.split(" ").includes(GMAIL_SEND_SCOPE)) throw new AppError(403, "GMAIL_SCOPE_MISSING", "Gmail send permission was not granted.");
    const existing = await prisma.gmailConnection.findUnique({ where: { userId: currentUserId } });
    if (existing && existing.googleSubject !== identity.sub) throw new AppError(409, "GMAIL_ACCOUNT_ALREADY_CONNECTED", "Disconnect the existing Gmail account before connecting another.");
    const refreshToken = tokens.refresh_token ?? (existing?.googleSubject === identity.sub ? decryptOAuthToken(existing.encryptedRefreshToken) : null);
    if (!refreshToken) throw new AppError(422, "GMAIL_REFRESH_MISSING", "Google did not issue ongoing send permission. Connect again.");
    return prisma.gmailConnection.upsert({
      where: { userId: currentUserId },
      create: { userId: currentUserId, googleSubject: identity.sub, email: identity.email.toLowerCase(), encryptedAccessToken: encryptOAuthToken(tokens.access_token), encryptedRefreshToken: encryptOAuthToken(refreshToken), accessExpiresAt: new Date(Date.now() + tokens.expires_in * 1000), scopes: tokens.scope },
      update: { googleSubject: identity.sub, email: identity.email.toLowerCase(), encryptedAccessToken: encryptOAuthToken(tokens.access_token), encryptedRefreshToken: encryptOAuthToken(refreshToken), accessExpiresAt: new Date(Date.now() + tokens.expires_in * 1000), scopes: tokens.scope },
    });
  }

  async gmailStatus(userId: string): Promise<{ connected: boolean; email: string | null; needsReconnect: boolean }> {
    const connection = await prisma.gmailConnection.findUnique({ where: { userId } });
    return { connected: Boolean(connection), email: connection?.email ?? null, needsReconnect: false };
  }

  async accessToken(userId: string): Promise<string> {
    const connection = await prisma.gmailConnection.findUnique({ where: { userId } });
    if (!connection) throw new AppError(422, "GMAIL_NOT_CONNECTED", "Connect Gmail in Settings before sending.");
    if (connection.accessExpiresAt.getTime() > Date.now() + 60_000) return decryptOAuthToken(connection.encryptedAccessToken);
    let tokens;
    try { tokens = await this.provider.refresh(decryptOAuthToken(connection.encryptedRefreshToken)); }
    catch (error) {
      if (error instanceof AppError && error.code === "GOOGLE_AUTH_EXPIRED") {
        await prisma.gmailConnection.delete({ where: { userId } });
        throw new AppError(422, "GMAIL_RECONNECT_REQUIRED", "Gmail authorization expired or was revoked. Reconnect in Settings.");
      }
      throw error;
    }
    await prisma.gmailConnection.update({ where: { userId }, data: { encryptedAccessToken: encryptOAuthToken(tokens.access_token), encryptedRefreshToken: tokens.refresh_token ? encryptOAuthToken(tokens.refresh_token) : connection.encryptedRefreshToken, accessExpiresAt: new Date(Date.now() + tokens.expires_in * 1000) } });
    return tokens.access_token;
  }

  async disconnectGmail(userId: string): Promise<boolean> {
    const connection = await prisma.gmailConnection.findUnique({ where: { userId } });
    if (!connection) return true;
    const token = decryptOAuthToken(connection.encryptedRefreshToken);
    let revoked = false;
    try { await this.provider.revoke(token); revoked = true; }
    catch (error) { console.warn(JSON.stringify({ event: "gmail_revoke_failed", userId, reason: error instanceof Error ? error.name : "unknown_error" })); }
    await prisma.gmailConnection.delete({ where: { userId } });
    return revoked;
  }
}
