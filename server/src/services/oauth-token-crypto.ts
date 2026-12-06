import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

export function oauthTokenEncryptionReady(): boolean {
  const encoded = env.OAUTH_TOKEN_ENCRYPTION_KEY;
  const key = encoded ? Buffer.from(encoded, "base64") : Buffer.alloc(0);
  return key.length === 32 && key.toString("base64") === encoded;
}

function encryptionKey(): Buffer {
  if (!oauthTokenEncryptionReady()) {
    throw new AppError(503, "OAUTH_NOT_CONFIGURED", "OAuth token encryption is not configured.");
  }
  return Buffer.from(env.OAUTH_TOKEN_ENCRYPTION_KEY!, "base64");
}

export function encryptOAuthToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${ciphertext.toString("base64url")}`;
}

export function decryptOAuthToken(value: string): string {
  const [version, iv, tag, ciphertext] = value.split(":");
  if (version !== "v1" || !iv || !tag || !ciphertext) throw new Error("Invalid encrypted OAuth token.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}
