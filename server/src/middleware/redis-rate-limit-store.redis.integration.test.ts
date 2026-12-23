import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { connectRedis, redisClient } from "../config/redis.js";
import { isolatedTestRedis } from "../test-support/isolated-databases.js";
import { RedisRateLimitStore } from "./redis-rate-limit-store.js";

const testRedisUrl = isolatedTestRedis();

describe.runIf(Boolean(testRedisUrl))("shared rate limits on isolated Redis", () => {
  it("shares atomic counters across instances, isolates scopes and expires counters", async () => {
    await connectRedis();
    const scope = randomUUID();
    const first = new RedisRateLimitStore(scope);
    const second = new RedisRateLimitStore(scope);
    const other = new RedisRateLimitStore(`${scope}-other`);
    for (const store of [first, second, other]) store.init({ windowMs: 200 });
    try {
      const counts = await Promise.all([first.increment("client"), second.increment("client")]);
      expect(counts.map((count) => count.totalHits).sort()).toEqual([1, 2]);
      expect(counts.every((count) => count.resetTime.getTime() > Date.now())).toBe(true);
      expect((await other.increment("client")).totalHits).toBe(1);
      await first.decrement("client");
      expect((await second.increment("client")).totalHits).toBe(2);
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect((await first.increment("client")).totalHits).toBe(1);
    } finally {
      await Promise.all([first.resetKey("client"), other.resetKey("client")]);
      await redisClient.quit();
    }
  });
});
