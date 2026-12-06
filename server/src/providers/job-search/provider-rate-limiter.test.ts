import { describe, expect, it, vi } from "vitest";
import { RedisProviderRateLimiter } from "./provider-rate-limiter.js";

describe("distributed provider rate limiting", () => {
  it("spaces requests from separate board instances under one platform key", async () => {
    const set = vi.fn().mockResolvedValueOnce("OK").mockResolvedValueOnce(null).mockResolvedValueOnce("OK");
    const pttl = vi.fn().mockResolvedValue(1);
    const limiter = new RedisProviderRateLimiter({ set, pttl }, { greenhouse: 25 });
    await Promise.all([limiter.acquire("greenhouse:acme"), limiter.acquire("greenhouse:other")]);
    expect(set).toHaveBeenCalledTimes(3);
    expect(set.mock.calls.every((call) => call[0] === "rolescout:job-provider:greenhouse:slot")).toBe(true);
    expect(pttl).toHaveBeenCalledOnce();
  });

  it("cancels while waiting for a provider slot", async () => {
    const set = vi.fn().mockResolvedValue(null);
    const pttl = vi.fn().mockResolvedValue(10_000);
    const limiter = new RedisProviderRateLimiter({ set, pttl }, { adzuna: 10_000 });
    const controller = new AbortController();
    const pending = limiter.acquire("adzuna", controller.signal);
    await vi.waitFor(() => expect(pttl).toHaveBeenCalledOnce());
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "SEARCH_CANCELLED" });
    expect(set).toHaveBeenCalledOnce();
  });
});
