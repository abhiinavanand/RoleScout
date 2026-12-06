import { describe, expect, it, vi } from "vitest";
import { ApplicationMaterialsService } from "./application-materials-service.js";

describe("ApplicationMaterialsService", () => {
  it("uses only profile and job facts and leaves the draft for review", async () => {
    const profile = { headline: "Backend Engineer", skills: ["TypeScript"], experience: [{ name: "Engineer", role: "Engineer", company: "Acme" }] };
    const job = { title: "Backend Engineer", companyName: "Example Co", description: "TypeScript and Docker required", location: null, workplaceType: null, employmentType: null, salaryMin: null, salaryMax: null, salaryCurrency: null, rawData: null };
    const service = new ApplicationMaterialsService({ getProfile: vi.fn().mockResolvedValue(profile) }, { findById: vi.fn().mockResolvedValue(job) });
    const result = await service.generate("user_1", "job_1");
    expect(result.coverLetter).toContain("TypeScript");
    expect(result.coverLetter).toContain("Example Co");
    expect(result.coverLetter).not.toContain("Docker");
    expect(result.reviewNotes.some((note) => note.includes("Docker"))).toBe(true);
  });

  it("requires an owned profile", async () => {
    const service = new ApplicationMaterialsService({ getProfile: vi.fn().mockResolvedValue(null) }, { findById: vi.fn().mockResolvedValue({ title: "Engineer" }) });
    await expect(service.generate("user_1", "job_1")).rejects.toMatchObject({ code: "PROFILE_INCOMPLETE" });
  });
});
