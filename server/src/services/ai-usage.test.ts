import { beforeEach, describe, expect, it, vi } from "vitest";

const counts = vi.hoisted(() => new Map<string, number>());
vi.mock("../config/redis.js", () => ({ redisClient: {
  isReady: true,
  incr: vi.fn(async (key: string) => { const value = (counts.get(key) ?? 0) + 1; counts.set(key, value); return value; }),
  expire: vi.fn().mockResolvedValue(true),
} }));

import { reserveAiRequest } from "./ai-usage.js";

describe("AI request budget", () => {
  beforeEach(() => counts.clear());

  it("enforces one shared daily limit across concurrent requests", async () => {
    const attempts = await Promise.allSettled([reserveAiRequest("job", 2), reserveAiRequest("job", 2), reserveAiRequest("job", 2)]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(2);
    expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(1);
  });
});
