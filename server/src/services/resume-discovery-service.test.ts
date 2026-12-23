import { describe, expect, it, vi } from "vitest";
import type { JobRepository } from "../repositories/job-repository.js";
import type { ResumeRepository } from "../repositories/resume-repository.js";
import type { JobSearchParams } from "../types/jobs.js";
import { candidateProfileSchema } from "../types/profile.js";
import { extractResumeFacts } from "./resume-facts.js";

vi.mock("./resolve-search-location.js", () => ({ resolveSearchLocation: async (_userId: string, plan: JobSearchParams) =>
  ({ ...plan, locationKind: plan.locationKind === "custom" ? "city" : plan.locationKind }) }));

import { ResumeDiscoveryService } from "./resume-discovery-service.js";

const profile = candidateProfileSchema.parse({ headline: "Backend & DevOps Developer", location: "Raipur, India",
  skills: ["Node.js", "REST", "PostgreSQL", "Docker", "Kubernetes", "Jenkins", "Terraform"],
  experience: [{ name: "Backend Intern", role: "Backend Intern", kind: "internship" }] });
const facts = extractResumeFacts(profile, { suggestedRoles: ["Backend Developer", "DevOps Engineer"], experienceLevel: "entry" });

function discovery(storedStatus: "PENDING" | "COMPLETED") {
  const searches = { createProfileSearch: vi.fn(async (_userId: string, query: string, location: string | undefined, _filters: unknown) =>
    ({ id: `${query}:${location}`, query, location, processingStatus: storedStatus })),
    createResumeSearch: vi.fn(), createResumeLocationSearch: vi.fn() };
  const profiles = { getProfile: vi.fn(async () => profile), getLatestSuccessfulAnalysis: vi.fn(async () => ({ facts })) };
  const enqueue = vi.fn(async () => undefined);
  return { service: new ResumeDiscoveryService(searches as unknown as JobRepository, profiles as unknown as ResumeRepository, enqueue, () => true), searches, enqueue };
}

describe("resume-driven discovery", () => {
  it("uses scheduled preferences with strict filters across experience levels", async () => {
    const { service, searches } = discovery("COMPLETED");
    await service.startForUser("user-1", { targetRoles: ["Backend Developer"], locations: ["Raipur, India"], experienceLevels: ["entry", "senior"] });
    const filters = searches.createProfileSearch.mock.calls.map((call) => call[3]);
    expect(filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ experienceLevel: "ENTRY_LEVEL", strictExperience: true, strictLocation: true }),
      expect.objectContaining({ experienceLevel: "SENIOR_LEVEL", strictExperience: true, strictLocation: true }),
    ]));
    expect(filters.length).toBeLessThanOrEqual(10);
  });
  it("plans both career paths without using the combined headline as a provider query", async () => {
    const { service, searches, enqueue } = discovery("PENDING");
    const preview = await service.preview("user-1");
    expect(preview.suggestedRoles).toEqual(["Backend Developer", "DevOps Engineer"]);
    expect(preview.plans.map((plan) => plan.query)).toContain("DevOps Engineer");
    expect(preview.plans.map((plan) => plan.query)).toContain("Backend Developer");
    expect(preview.plans.every((plan) => plan.location === "Raipur, India")).toBe(true);
    await service.startForUser("user-1");
    expect(searches.createProfileSearch).toHaveBeenCalledTimes(6);
    expect(enqueue).toHaveBeenCalledTimes(6);
  });

  it("provides deterministic suggested roles when Gemini analysis is unavailable", async () => {
    const searches = { createProfileSearch: vi.fn(), createResumeSearch: vi.fn(), createResumeLocationSearch: vi.fn() };
    const profiles = { getProfile: vi.fn(async () => profile), getLatestSuccessfulAnalysis: vi.fn(async () => null) };
    const service = new ResumeDiscoveryService(searches as unknown as JobRepository, profiles as unknown as ResumeRepository, vi.fn(), () => true);
    const preview = await service.preview("user-1");
    expect(preview.suggestedRoles).toEqual(["Backend Developer", "DevOps Engineer"]);
    expect(preview.plans.map((plan) => plan.query)).toEqual(["Backend Developer", "DevOps Engineer", "Junior Backend Developer", "Backend Intern", "Junior DevOps Engineer", "DevOps Intern"]);
  });

  it("reuses completed zero-result searches without queueing another paid provider run", async () => {
    const { service, enqueue } = discovery("COMPLETED");
    await service.startForUser("user-1");
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("automatically starts the two core role searches after resume processing", async () => {
    const searches = { createProfileSearch: vi.fn(),
      createResumeSearch: vi.fn(async (_userId: string, _resumeId: string, query: string) => ({ id: `resume:${query}`, processingStatus: "PENDING" })),
      createResumeLocationSearch: vi.fn(async (_userId: string, _resumeId: string, query: string) => ({ id: `auto:${query}`, processingStatus: "PENDING" })) };
    const profiles = { getProfile: vi.fn(async () => profile), getLatestSuccessfulAnalysis: vi.fn(async () => ({ facts })) };
    const enqueue = vi.fn(async () => undefined);
    const service = new ResumeDiscoveryService(searches as unknown as JobRepository, profiles as unknown as ResumeRepository, enqueue, () => true);
    await service.startForResume("user-1", "resume-1");
    expect(searches.createResumeSearch).toHaveBeenCalledWith("user-1", "resume-1", "Backend Developer", "Raipur, India", expect.any(Object));
    expect(searches.createResumeLocationSearch).toHaveBeenCalledWith("user-1", "resume-1", "DevOps Engineer", "Raipur, India", expect.any(Object));
    expect(enqueue).toHaveBeenCalledTimes(2);
  });

  it("reports an incomplete profile when no role can be evidenced or reviewed", async () => {
    const searches = { createProfileSearch: vi.fn(), createResumeSearch: vi.fn(), createResumeLocationSearch: vi.fn() };
    const profiles = { getProfile: vi.fn(async () => candidateProfileSchema.parse({ skills: ["Cooking"] })), getLatestSuccessfulAnalysis: vi.fn(async () => null) };
    const service = new ResumeDiscoveryService(searches as unknown as JobRepository, profiles as unknown as ResumeRepository, vi.fn(), () => true);
    expect((await service.preview("user-1")).plans).toEqual([]);
    await expect(service.startForUser("user-1")).rejects.toMatchObject({ code: "PROFILE_INCOMPLETE" });
  });
});

vi.mock("./discovery-control.js", () => ({ requireDiscoveryEnabled: async () => undefined, isDiscoveryEnabled: async () => true }));
