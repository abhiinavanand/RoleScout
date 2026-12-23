import { afterEach, describe, expect, it, vi } from "vitest";

const redis = vi.hoisted(() => ({
  isReady: true,
  eval: vi.fn(),
}));

vi.mock("../config/redis.js", () => ({ redisClient: redis }));

import { RedisRateLimitStore } from "./redis-rate-limit-store.js";

afterEach(() => {
  vi.restoreAllMocks();
  redis.eval.mockReset();
  redis.isReady = true;
});

describe("rate limit storage failures", () => {
  it("handles a disconnect while decrementing a successful request", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const store = new RedisRateLimitStore("login");
    redis.eval.mockRejectedValue(new Error("sensitive connection details"));

    await expect(store.decrement("client")).resolves.toBeUndefined();
    expect(warning).toHaveBeenCalledWith(JSON.stringify({ event: "rate_limit_decrement_failed", scope: "login" }));
    await expect(store.increment("client")).rejects.toThrow();
  });

  it("fails closed for new requests when Redis is unavailable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const store = new RedisRateLimitStore("login");
    redis.isReady = false;

    await expect(store.decrement("client")).resolves.toBeUndefined();
    await expect(store.increment("client")).rejects.toThrow("Rate limit storage is unavailable.");
    expect(redis.eval).not.toHaveBeenCalled();
  });
});
