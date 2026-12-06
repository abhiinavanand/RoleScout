import { describe, expect, it, vi } from "vitest";
vi.mock("../config/env.js", () => ({ env: { OAUTH_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") } }));
import { decryptOAuthToken, encryptOAuthToken } from "./oauth-token-crypto.js";

describe("OAuth token encryption", () => {
  it("encrypts with random authenticated nonces and rejects tampering", () => {
    const first = encryptOAuthToken("sensitive-token");
    const second = encryptOAuthToken("sensitive-token");
    expect(first).not.toBe(second);
    expect(first).not.toContain("sensitive-token");
    expect(decryptOAuthToken(first)).toBe("sensitive-token");
    expect(() => decryptOAuthToken(`${first.slice(0, -1)}A`)).toThrow();
  });
});
