import { createHash } from "node:crypto";
import type { Store } from "express-rate-limit";
import { redisClient } from "../config/redis.js";

// Increment and expiration must be atomic to avoid permanent counters on failure.
const incrementScript = `
  local hits = redis.call('INCR', KEYS[1])
  if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
  return {hits, redis.call('PTTL', KEYS[1])}
`;

export class RedisRateLimitStore implements Store {
  private windowMs = 0;

  constructor(private readonly scope: string) {}

  init(options: { windowMs: number }): void {
    this.windowMs = options.windowMs;
  }

  private key(clientKey: string): string {
    const hash = createHash("sha256").update(clientKey).digest("hex");
    return `rolescout:rate-limit:${this.scope}:${hash}`;
  }

  private requireRedis(): void {
    if (!redisClient.isReady) throw new Error("Rate limit storage is unavailable.");
  }

  async increment(clientKey: string) {
    this.requireRedis();
    const result = await redisClient.eval(incrementScript, {
      keys: [this.key(clientKey)],
      arguments: [String(this.windowMs)],
    });
    if (!Array.isArray(result) || result.length !== 2) throw new Error("Invalid rate limit response.");
    const [hits, ttl] = result.map(Number);
    if (!Number.isFinite(hits) || !Number.isFinite(ttl) || ttl < 0) throw new Error("Invalid rate limit expiry.");
    return { totalHits: hits, resetTime: new Date(Date.now() + ttl) };
  }

  async decrement(clientKey: string): Promise<void> {
    try {
      this.requireRedis();
      await redisClient.eval(
        "if tonumber(redis.call('GET', KEYS[1]) or '0') > 0 then redis.call('DECR', KEYS[1]) end",
        { keys: [this.key(clientKey)], arguments: [] },
      );
    } catch {
      // Successful-request decrements run after the response has finished.
      // A temporary overcount is safer than an unhandled rejection.
      console.warn(JSON.stringify({ event: "rate_limit_decrement_failed", scope: this.scope }));
    }
  }

  async resetKey(clientKey: string): Promise<void> {
    this.requireRedis();
    await redisClient.del(this.key(clientKey));
  }
}
