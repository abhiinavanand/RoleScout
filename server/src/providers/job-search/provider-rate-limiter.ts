import { AppError } from "../../utils/errors.js";

type RateLimitRedis = {
  set(key: string, value: string, mode: "PX", duration: number, flag: "NX"): Promise<string | null>;
  pttl(key: string): Promise<number>;
};

export interface ProviderRateLimiter {
  acquire(source: string, signal?: AbortSignal): Promise<void>;
}

function waitForSlot(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AppError(499, "SEARCH_CANCELLED", "Search was cancelled."));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AppError(499, "SEARCH_CANCELLED", "Search was cancelled."));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class RedisProviderRateLimiter implements ProviderRateLimiter {
  constructor(
    private readonly redis: RateLimitRedis,
    private readonly intervalsMs: Record<string, number>,
  ) {}

  async acquire(source: string, signal?: AbortSignal): Promise<void> {
    const platform = source.split(":", 1)[0];
    const interval = this.intervalsMs[platform] ?? 0;
    if (interval <= 0) return;
    const key = `rolescout:job-provider:${platform}:slot`;
    while (true) {
      if (signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
      const acquired = await this.redis.set(key, "1", "PX", interval, "NX");
      if (acquired === "OK") return;
      const remaining = await this.redis.pttl(key);
      await waitForSlot(Math.max(25, Math.min(interval, remaining > 0 ? remaining : 25)), signal);
    }
  }
}
