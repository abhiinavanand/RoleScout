import { afterEach, expect, it, vi } from "vitest";
import { ApiRequestError, apiRequest } from "./client";

afterEach(() => vi.unstubAllGlobals());

it("exposes Retry-After seconds from a limited authentication response", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: false, error: { message: "Too many authentication attempts." } }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": "75" },
  })));
  await expect(apiRequest("/auth/login", { method: "POST" })).rejects.toMatchObject({
    name: "ApiRequestError",
    message: "Too many authentication attempts.",
    retryAfterSeconds: 75,
  } satisfies Partial<ApiRequestError>);
});
