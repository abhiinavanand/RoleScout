import { afterEach, describe, expect, it, vi } from "vitest";
import { isolatedTestDatabase, isolatedTestRedis } from "./isolated-databases.js";

afterEach(() => vi.unstubAllEnvs());

describe("integration test isolation", () => {
  it("accepts matching local disposable database URLs", () => {
    const url = "postgresql://test:test@127.0.0.1:5432/rolescout_verify_ci";
    vi.stubEnv("TEST_DATABASE_URL", url);
    vi.stubEnv("DATABASE_URL", url);
    expect(isolatedTestDatabase()).toBe(url);
  });

  it("rejects development, remote and mismatched databases", () => {
    for (const url of [
      "postgresql://localhost/rolescout",
      "postgresql://remote.example/rolescout_verify_ci",
      "postgresql://localhost/rolescout_verify_ci",
    ]) {
      vi.stubEnv("TEST_DATABASE_URL", url);
      vi.stubEnv("DATABASE_URL", url.endsWith("verify_ci") && url.includes("localhost") ? "different" : url);
      expect(isolatedTestDatabase).toThrow();
    }
  });

  it("requires the Redis test endpoint to match the local runtime endpoint", () => {
    vi.stubEnv("TEST_REDIS_URL", "redis://127.0.0.1:6379");
    vi.stubEnv("REDIS_URL", "redis://127.0.0.1:6379");
    expect(isolatedTestRedis()).toBe("redis://127.0.0.1:6379");
    vi.stubEnv("REDIS_URL", "redis://127.0.0.1:6380");
    expect(isolatedTestRedis).toThrow();
  });
});
