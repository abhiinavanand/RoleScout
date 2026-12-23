import { describe, expect, it, vi } from "vitest";
import type { Job } from "bullmq";
import type { JobDiscoveryPayload } from "../jobs/job-payloads.js";
import { isDiscoveryEnabled, requireDiscoveryEnabled } from "./discovery-control.js";
import { recoverPendingSearches } from "./resume-discovery-recovery.js";
import { ResumeDiscoveryService } from "./resume-discovery-service.js";
import { DiscoveryScheduleService } from "./discovery-schedule-service.js";
import { processJobDiscovery } from "../processors/job-discovery-processor.js";

const policy = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("../config/database.js", () => ({ prisma: { discoveryPolicy: policy } }));
vi.mock("../config/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../config/env.js")>();
  return { env: { ...original.env, DISCOVERY_ENABLED: true } };
});

describe("disabled discovery", () => {
  it("fails closed when the policy is missing, disabled or unavailable", async () => {
    policy.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ enabled: false })
      .mockRejectedValueOnce(new Error("database unavailable"));
    await expect(requireDiscoveryEnabled()).rejects.toMatchObject({ code: "DISCOVERY_DISABLED" });
    await expect(requireDiscoveryEnabled()).rejects.toMatchObject({ code: "DISCOVERY_DISABLED" });
    await expect(requireDiscoveryEnabled()).rejects.toMatchObject({ code: "DISCOVERY_POLICY_UNAVAILABLE" });
  });

  it("observes operator changes without restarting", async () => {
    policy.findUnique.mockResolvedValueOnce({ enabled: true }).mockResolvedValueOnce({ enabled: false });
    expect(await isDiscoveryEnabled()).toBe(true);
    expect(await isDiscoveryEnabled()).toBe(false);
  });

  it("rejects direct execution and queued worker processing", async () => {
    policy.findUnique.mockResolvedValue({ enabled: false });
    await expect(requireDiscoveryEnabled()).rejects.toMatchObject({ code: "DISCOVERY_DISABLED" });
    await expect(processJobDiscovery({ data: { searchId: "existing" } } as Job<JobDiscoveryPayload>))
      .rejects.toMatchObject({ code: "DISCOVERY_DISABLED" });
  });

  it("does not recover or enqueue pending searches", async () => {
    policy.findUnique.mockResolvedValue({ enabled: false });
    const searches = { listPendingSearches: vi.fn() };
    const enqueue = vi.fn();
    expect(await recoverPendingSearches(searches, enqueue)).toBe(0);
    expect(searches.listPendingSearches).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("does not start profile, resume or scheduled discovery", async () => {
    policy.findUnique.mockResolvedValue({ enabled: false });
    const discovery = new ResumeDiscoveryService();
    await expect(discovery.startForUser("user")).rejects.toMatchObject({ code: "DISCOVERY_DISABLED" });
    expect(await discovery.startForResume("user", "resume")).toBeNull();
    const schedules = new DiscoveryScheduleService();
    await expect(schedules.run("user")).rejects.toMatchObject({ code: "DISCOVERY_DISABLED" });
    await expect(schedules.tick()).resolves.toBeUndefined();
  });
});
