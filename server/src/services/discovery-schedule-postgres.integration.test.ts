import { isolatedTestDatabase } from "../test-support/isolated-databases.js";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ paused: vi.fn(), start: vi.fn() }));
vi.mock("../queues/queue-config.js", () => ({ jobDiscoveryQueue: { isPaused: mocks.paused } }));
vi.mock("./resume-discovery-service.js", () => ({
  ResumeDiscoveryService: class { startForUser = mocks.start; },
}));

const isolated = Boolean(isolatedTestDatabase());

describe.runIf(isolated)("discovery schedules on isolated PostgreSQL", () => {
  let service: import("./discovery-schedule-service.js").DiscoveryScheduleService;
  let db: typeof import("../config/database.js").prisma;
  const users: string[] = [];
  const input = { enabled: true, paused: false, cadence: "daily" as const,
    preferences: { targetRoles: ["Backend Developer"], locations: ["Bengaluru, India"], experienceLevels: ["entry" as const] } };
  beforeAll(async () => {
    db = (await import("../config/database.js")).prisma;
    service = new (await import("./discovery-schedule-service.js")).DiscoveryScheduleService();
    for (let i = 0; i < 2; i++) {
      const user = await db.user.create({ data: { email: randomUUID() + "@example.test", name: "Schedule test", passwordHash: "test" } });
      users.push(user.id);
    }
    mocks.paused.mockResolvedValue(false);
    mocks.start.mockResolvedValue({});
  });
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  });
  it("claims a missed run once across concurrent workers and advances from now", async () => {
    await service.save(users[0], input);
    const due = new Date(Date.now() - 10 * 86_400_000);
    await db.discoverySchedule.update({ where: { userId: users[0] }, data: { nextRunAt: due } });
    mocks.start.mockClear();
    await Promise.all([service.run(users[0], due), service.run(users[0], due)]);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    const saved = await service.get(users[0]);
    expect(saved?.nextRunAt?.getTime()).toBeGreaterThan(Date.now());
    expect(await service.get(users[1])).toBeNull();
  });
  it("skips paused schedules and never bypasses a paused discovery queue", async () => {
    await service.save(users[0], { ...input, paused: true });
    mocks.start.mockClear();
    await service.tick();
    expect(mocks.start).not.toHaveBeenCalled();
    await service.save(users[0], input);
    mocks.paused.mockResolvedValueOnce(true);
    await expect(service.run(users[0])).rejects.toMatchObject({ code: "DISCOVERY_PAUSED" });
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("records provider unavailability without retrying a missed interval", async () => {
    mocks.start.mockRejectedValueOnce(new Error("unavailable"));
    await expect(service.run(users[0])).rejects.toThrow("unavailable");
    expect((await service.get(users[0]))?.lastStatus).toBe("DISCOVERY_FAILED");
  });
});

vi.mock("./discovery-control.js", () => ({ requireDiscoveryEnabled: async () => undefined, isDiscoveryEnabled: async () => true }));
