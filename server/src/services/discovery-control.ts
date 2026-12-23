import { env } from "../config/env.js";
import { prisma } from "../config/database.js";
import { AppError } from "../utils/errors.js";

// Both deployment configuration and the shared operator policy must allow discovery.
// A missing row or database outage never authorizes external requests.
export async function requireDiscoveryEnabled(): Promise<void> {
  if (!env.DISCOVERY_ENABLED) {
    throw new AppError(503, "DISCOVERY_DISABLED", "Job discovery is currently paused.");
  }
  let policy: { enabled: boolean } | null;
  try {
    policy = await prisma.discoveryPolicy.findUnique({ where: { id: "global" }, select: { enabled: true } });
  } catch {
    throw new AppError(503, "DISCOVERY_POLICY_UNAVAILABLE", "Job discovery is currently unavailable.");
  }
  if (!policy?.enabled) throw new AppError(503, "DISCOVERY_DISABLED", "Job discovery is currently paused.");
}

export async function isDiscoveryEnabled(): Promise<boolean> {
  try {
    await requireDiscoveryEnabled();
    return true;
  } catch {
    return false;
  }
}
