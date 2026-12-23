import { afterEach, describe, expect, it } from "vitest";
import { env } from "../config/env.js";
import { prisma } from "../config/database.js";
import { isolatedTestDatabase } from "../test-support/isolated-databases.js";
import { getAccountProviderUsage, reserveProviderRequest } from "./provider-quota-service.js";

const database = isolatedTestDatabase();
const originalLimits = {
  JOB_PROVIDER_DAILY_REQUEST_LIMIT: env.JOB_PROVIDER_DAILY_REQUEST_LIMIT,
  JOB_PROVIDER_ACCOUNT_DAILY_REQUEST_LIMIT: env.JOB_PROVIDER_ACCOUNT_DAILY_REQUEST_LIMIT,
  APIFY_DAILY_BUDGET_USD: env.APIFY_DAILY_BUDGET_USD,
  APIFY_ACCOUNT_DAILY_BUDGET_USD: env.APIFY_ACCOUNT_DAILY_BUDGET_USD,
  JOB_PROVIDER_DAILY_BUDGET_USD: env.JOB_PROVIDER_DAILY_BUDGET_USD,
  JOB_PROVIDER_ACCOUNT_DAILY_BUDGET_USD: env.JOB_PROVIDER_ACCOUNT_DAILY_BUDGET_USD,
};

afterEach(() => Object.assign(env, originalLimits));

describe.runIf(Boolean(database))("durable provider reservations", () => {
  it("atomically enforces global and account quotas under contention", async () => {
    const now = new Date("2099-01-01T12:00:00Z");
    Object.assign(env, { JOB_PROVIDER_DAILY_REQUEST_LIMIT: 3, JOB_PROVIDER_ACCOUNT_DAILY_REQUEST_LIMIT: 2,
      APIFY_DAILY_BUDGET_USD: 1, APIFY_ACCOUNT_DAILY_BUDGET_USD: 1 });
    const day = now.toISOString().slice(0, 10);
    try {
      const results = await Promise.allSettled(Array.from({ length: 12 }, (_, index) =>
        reserveProviderRequest({ userId: index % 2 ? "quota-test-a" : "quota-test-b", searchId: `search-${index}` }, 0, 0, now)));
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(3);
      const rows = await prisma.providerDailyUsage.findMany({ where: { day } });
      expect(rows.find((row) => row.scope === "global")?.requests).toBe(3n);
      expect(rows.filter((row) => row.scope === "account").every((row) => row.requests <= 2n)).toBe(true);
      const usage = await getAccountProviderUsage("quota-test-a", now);
      expect(usage.requests).toBeLessThanOrEqual(2);
      expect(usage.globalRequestLimitReached).toBe(true);
    } finally {
      await prisma.providerDailyUsage.deleteMany({ where: { day } });
    }
  });

  it("reserves actor caps once, charges polls as requests, and rolls back denied reservations", async () => {
    const now = new Date("2099-01-02T12:00:00Z");
    Object.assign(env, { JOB_PROVIDER_DAILY_REQUEST_LIMIT: 10, JOB_PROVIDER_ACCOUNT_DAILY_REQUEST_LIMIT: 10,
      APIFY_DAILY_BUDGET_USD: 0.5, APIFY_ACCOUNT_DAILY_BUDGET_USD: 0.25,
      JOB_PROVIDER_DAILY_BUDGET_USD: 1, JOB_PROVIDER_ACCOUNT_DAILY_BUDGET_USD: 0.5 });
    const day = now.toISOString().slice(0, 10);
    const account = { userId: "quota-test-a", searchId: "test-search" };
    try {
      await reserveProviderRequest(account, 0.25, 0.25, now);
      await reserveProviderRequest(account, 0, 0, now);
      await expect(reserveProviderRequest(account, 0.25, 0.25, now)).rejects.toMatchObject({ code: "PROVIDER_DAILY_QUOTA_EXCEEDED" });
      await reserveProviderRequest({ userId: "quota-test-b", searchId: "other" }, 0.25, 0.25, now);
      await expect(reserveProviderRequest({ userId: "quota-test-c", searchId: "third" }, 0.25, 0.25, now))
        .rejects.toMatchObject({ code: "PROVIDER_DAILY_QUOTA_EXCEEDED" });
      expect(await getAccountProviderUsage(account.userId, now)).toMatchObject({ requests: 2, apifyReservedUsd: 0.25, remainingApifyUsd: 0 });
      const global = await prisma.providerDailyUsage.findUniqueOrThrow({ where: { day_scope_subject: { day, scope: "global", subject: "all" } } });
      expect(global).toMatchObject({ requests: 3n, reservedMicrousd: 500_000n });
    } finally {
      await prisma.providerDailyUsage.deleteMany({ where: { day } });
    }
  });

  it("enforces total estimated spend for non-Apify requests", async () => {
    const now = new Date("2099-01-03T12:00:00Z");
    Object.assign(env, { JOB_PROVIDER_DAILY_REQUEST_LIMIT: 10, JOB_PROVIDER_ACCOUNT_DAILY_REQUEST_LIMIT: 10,
      JOB_PROVIDER_DAILY_BUDGET_USD: 0.03, JOB_PROVIDER_ACCOUNT_DAILY_BUDGET_USD: 0.02 });
    const day = now.toISOString().slice(0, 10);
    const first = { userId: "quota-test-a", searchId: "search" };
    try {
      await reserveProviderRequest(first, 0.02, 0, now);
      await expect(reserveProviderRequest(first, 0.01, 0, now)).rejects.toMatchObject({ code: "PROVIDER_DAILY_QUOTA_EXCEEDED" });
      await reserveProviderRequest({ userId: "quota-test-b", searchId: "other" }, 0.01, 0, now);
      await expect(reserveProviderRequest({ userId: "quota-test-c", searchId: "third" }, 0.01, 0, now))
        .rejects.toMatchObject({ code: "PROVIDER_DAILY_QUOTA_EXCEEDED" });
      expect(await getAccountProviderUsage(first.userId, now)).toMatchObject({ totalReservedUsd: 0.02, remainingUsd: 0 });
    } finally {
      await prisma.providerDailyUsage.deleteMany({ where: { day } });
    }
  });
});
