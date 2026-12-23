import { prisma } from "../config/database.js";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";
import { isDiscoveryEnabled } from "./discovery-control.js";

export type ProviderQuotaContext = { userId: string; searchId: string };

// Reservations are deliberately never refunded. A timeout can still incur a charge.
export async function reserveProviderRequest(
  context: ProviderQuotaContext,
  estimatedChargeUsd = 0,
  apifyChargeUsd = 0,
  now = new Date(),
): Promise<void> {
  if (!context.userId || !context.searchId || !Number.isFinite(estimatedChargeUsd) || estimatedChargeUsd < 0
    || !Number.isFinite(apifyChargeUsd) || apifyChargeUsd < 0 || apifyChargeUsd > estimatedChargeUsd
    || !Number.isSafeInteger(Math.ceil(estimatedChargeUsd * 1_000_000))
    || !Number.isSafeInteger(Math.ceil(apifyChargeUsd * 1_000_000))) {
    throw new AppError(503, "PROVIDER_QUOTA_UNAVAILABLE", "Provider quota cannot be verified.");
  }
  const day = now.toISOString().slice(0, 10);
  const charge = BigInt(Math.ceil(apifyChargeUsd * 1_000_000));
  const totalCharge = BigInt(Math.ceil(estimatedChargeUsd * 1_000_000));
  const limits = [
    { scope: "global", subject: "all", requests: BigInt(env.JOB_PROVIDER_DAILY_REQUEST_LIMIT), charge: BigInt(Math.floor(env.APIFY_DAILY_BUDGET_USD * 1_000_000)), totalCharge: BigInt(Math.floor(env.JOB_PROVIDER_DAILY_BUDGET_USD * 1_000_000)) },
    { scope: "account", subject: context.userId, requests: BigInt(env.JOB_PROVIDER_ACCOUNT_DAILY_REQUEST_LIMIT), charge: BigInt(Math.floor(env.APIFY_ACCOUNT_DAILY_BUDGET_USD * 1_000_000)), totalCharge: BigInt(Math.floor(env.JOB_PROVIDER_ACCOUNT_DAILY_BUDGET_USD * 1_000_000)) },
  ];
  try {
    await prisma.$transaction(async (tx) => {
      // Always acquire global before account to keep concurrent reservations ordered.
      for (const limit of limits) {
        const key = { day, scope: limit.scope, subject: limit.subject };
        await tx.providerDailyUsage.createMany({ data: [key], skipDuplicates: true });
        const updated = await tx.providerDailyUsage.updateMany({
          where: { ...key, requests: { lt: limit.requests },
            ...(charge > 0n ? { reservedMicrousd: { lte: limit.charge - charge } } : {}),
            ...(totalCharge > 0n ? { totalReservedMicrousd: { lte: limit.totalCharge - totalCharge } } : {}) },
          data: { requests: { increment: 1 }, reservedMicrousd: { increment: charge }, totalReservedMicrousd: { increment: totalCharge } },
        });
        if (!updated.count) throw new AppError(429, "PROVIDER_DAILY_QUOTA_EXCEEDED", "The daily provider allowance has been reached.");
      }
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(503, "PROVIDER_QUOTA_UNAVAILABLE", "Provider quota cannot be verified.");
  }
}

export async function getAccountProviderUsage(userId: string, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const rows = await prisma.providerDailyUsage.findMany({
    where: { day, OR: [{ scope: "global", subject: "all" }, { scope: "account", subject: userId }] },
  });
  const global = rows.find((row) => row.scope === "global");
  const account = rows.find((row) => row.scope === "account");
  const requests = Number(account?.requests ?? 0);
  const reservedUsd = Number(account?.reservedMicrousd ?? 0) / 1_000_000;
  return {
    day,
    discoveryEnabled: await isDiscoveryEnabled(),
    requests,
    requestLimit: env.JOB_PROVIDER_ACCOUNT_DAILY_REQUEST_LIMIT,
    remainingRequests: Math.max(0, env.JOB_PROVIDER_ACCOUNT_DAILY_REQUEST_LIMIT - requests),
    apifyReservedUsd: reservedUsd,
    apifyLimitUsd: env.APIFY_ACCOUNT_DAILY_BUDGET_USD,
    remainingApifyUsd: Math.max(0, env.APIFY_ACCOUNT_DAILY_BUDGET_USD - reservedUsd),
    totalReservedUsd: Number(account?.totalReservedMicrousd ?? 0) / 1_000_000,
    totalLimitUsd: env.JOB_PROVIDER_ACCOUNT_DAILY_BUDGET_USD,
    remainingUsd: Math.max(0, env.JOB_PROVIDER_ACCOUNT_DAILY_BUDGET_USD - Number(account?.totalReservedMicrousd ?? 0) / 1_000_000),
    globalRequestLimitReached: (global?.requests ?? 0n) >= BigInt(env.JOB_PROVIDER_DAILY_REQUEST_LIMIT),
    globalApifyLimitReached: Number(global?.reservedMicrousd ?? 0n) / 1_000_000 + env.APIFY_MAX_CHARGE_USD > env.APIFY_DAILY_BUDGET_USD,
  };
}
