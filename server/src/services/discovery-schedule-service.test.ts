import { describe, expect, it } from "vitest";
import { nextDiscoveryRun, scheduleInputSchema } from "./discovery-schedule-service.js";

describe("discovery schedule validation", () => {
  it("uses bounded UTC intervals after the current time", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    expect(nextDiscoveryRun("daily", now).toISOString()).toBe("2026-12-15T12:00:00.000Z");
    expect(nextDiscoveryRun("three_days", now).toISOString()).toBe("2026-12-17T12:00:00.000Z");
    expect(nextDiscoveryRun("weekly", now).toISOString()).toBe("2026-12-21T12:00:00.000Z");
  });
  it("requires explicit roles, locations and experience preferences", () => {
    expect(scheduleInputSchema.safeParse({ enabled: true, paused: false, cadence: "daily",
      preferences: { targetRoles: ["Backend Developer"], locations: [], experienceLevels: ["entry"] } }).success).toBe(false);
  });
});
