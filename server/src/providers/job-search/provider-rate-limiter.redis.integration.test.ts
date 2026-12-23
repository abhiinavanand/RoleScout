import { isolatedTestRedis } from "../../test-support/isolated-databases.js";
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { describe, expect, it } from "vitest";
import { RedisProviderRateLimiter } from "./provider-rate-limiter.js";

const testRedisUrl = isolatedTestRedis();

describe.runIf(Boolean(testRedisUrl))("isolated Redis provider spacing", () => {
  it("shares a provider slot across independent Redis clients", async () => {
    if (!testRedisUrl) throw new Error("TEST_REDIS_URL is required.");
    const firstRedis = new Redis(testRedisUrl);
    const secondRedis = new Redis(testRedisUrl);
    const source = `test-${randomUUID()}`;
    const key = `rolescout:job-provider:${source}:slot`;
    try {
      const first = new RedisProviderRateLimiter(firstRedis, { [source]: 100 });
      const second = new RedisProviderRateLimiter(secondRedis, { [source]: 100 });
      await first.acquire(source);
      const started = Date.now();
      await second.acquire(source);
      expect(Date.now() - started).toBeGreaterThanOrEqual(80);
    } finally {
      await firstRedis.del(key);
      await Promise.all([firstRedis.quit(), secondRedis.quit()]);
    }
  });
});
