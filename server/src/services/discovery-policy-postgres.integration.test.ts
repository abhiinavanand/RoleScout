import { isolatedTestDatabase } from "../test-support/isolated-databases.js";
import { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { isDiscoveryEnabled, requireDiscoveryEnabled } from "./discovery-control.js";

vi.mock("../config/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../config/env.js")>();
  return { env: { ...original.env, DISCOVERY_ENABLED: true } };
});

const databaseUrl = isolatedTestDatabase();

describe.runIf(Boolean(databaseUrl))("durable discovery policy", () => {
  it("fails closed by default and observes persisted changes across clients", async () => {
    if (!databaseUrl) throw new Error("TEST_DATABASE_URL is required.");
    const operator = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    const previous = await operator.discoveryPolicy.findUnique({ where: { id: "global" } });
    try {
      await operator.discoveryPolicy.deleteMany({ where: { id: "global" } });
      expect(await isDiscoveryEnabled()).toBe(false);
      await operator.discoveryPolicy.create({ data: { id: "global", enabled: true } });
      await expect(requireDiscoveryEnabled()).resolves.toBeUndefined();
      await operator.$disconnect();
      await operator.discoveryPolicy.update({ where: { id: "global" }, data: { enabled: false } });
      expect(await isDiscoveryEnabled()).toBe(false);
    } finally {
      if (previous) {
        await operator.discoveryPolicy.upsert({
          where: { id: "global" }, create: previous, update: { enabled: previous.enabled },
        });
      } else {
        await operator.discoveryPolicy.deleteMany({ where: { id: "global" } });
      }
      await operator.$disconnect();
      const { prisma } = await import("../config/database.js");
      await prisma.$disconnect();
    }
  });
});
