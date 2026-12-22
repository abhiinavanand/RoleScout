import { describe, expect, it, vi } from "vitest";
import { RecommendationService } from "./recommendation-service.js";

const profile = {
  id: "profile_1", userId: "user_1", headline: "Backend Developer", summary: null, location: "Raipur",
  email: null, phone: null, yearsOfExperience: 2, education: [], skills: ["Node.js"],
  experience: [{ name: "Backend Developer", description: "", technologies: [], company: "", role: "Backend Developer", location: "", startDate: "", endDate: "" }],
  projects: [], certifications: [], links: [], createdAt: new Date(), updatedAt: new Date(),
};

function job(id: string, title: string, postedAt: Date | null = null) {
  return { id, externalId: id, source: "test", title, companyName: "Example Co", companyUrl: null,
    jobUrl: `https://example.com/jobs/${id}`, location: "Raipur", workplaceType: "onsite", employmentType: "full-time",
    description: "2 years experience. Node.js.", salaryMin: null, salaryMax: null, salaryCurrency: null,
    salaryPeriod: null, expiresAt: null, sourceUrl: null, rawData: null, postedAt,
    createdAt: new Date("2026-01-01T00:00:00Z"), updatedAt: new Date("2026-01-01T00:00:00Z") };
}

function service() {
  return new RecommendationService(
    { getProfile: vi.fn().mockResolvedValue(profile) },
    { listForRecommendationsBatch: vi.fn().mockResolvedValue([job("job_1", "Backend Engineer"), job("job_2", "Graphic Designer")]) },
    { listJobIdsForUser: vi.fn().mockResolvedValue(["job_1"]) },
    { listStatusesForUser: vi.fn().mockResolvedValue([{ jobId: "job_1", status: "INTERVIEW" }]) },
  );
}

describe("RecommendationService", () => {
  it("ranks persisted jobs and attaches saved/application state", async () => {
    const result = await service().listForUser("user_1", 1, 20);
    expect(result.recommendations[0].job.id).toBe("job_1");
    expect(result.recommendations[0].state).toEqual({ saved: true, applicationStatus: "INTERVIEW" });
    expect(result.recommendations[1].state).toEqual({ saved: false, applicationStatus: null });
  });

  it("rejects missing or insufficient profiles", async () => {
    const missing = new RecommendationService({ getProfile: vi.fn().mockResolvedValue(null) }, { listForRecommendationsBatch: vi.fn() }, { listJobIdsForUser: vi.fn() }, { listStatusesForUser: vi.fn() });
    await expect(missing.listForUser("user_1", 1, 20)).rejects.toMatchObject({ code: "PROFILE_INCOMPLETE" });
    const incomplete = new RecommendationService({ getProfile: vi.fn().mockResolvedValue({ ...profile, headline: null, skills: [], experience: [] }) }, { listForRecommendationsBatch: vi.fn() }, { listJobIdsForUser: vi.fn() }, { listStatusesForUser: vi.fn() });
    await expect(incomplete.listForUser("user_1", 1, 20)).rejects.toMatchObject({ code: "PROFILE_INCOMPLETE" });
  });

  it("paginates ranked results and returns a valid empty page", async () => {
    const empty = new RecommendationService({ getProfile: vi.fn().mockResolvedValue(profile) }, { listForRecommendationsBatch: vi.fn().mockResolvedValue([]) }, { listJobIdsForUser: vi.fn().mockResolvedValue([]) }, { listStatusesForUser: vi.fn().mockResolvedValue([]) });
    await expect(empty.listForUser("user_1", 1, 20)).resolves.toMatchObject({ recommendations: [], total: 0, totalPages: 0 });
    await expect(service().listForUser("user_1", 2, 1)).resolves.toMatchObject({ page: 2, pageSize: 1, total: 2, recommendations: [{ job: { id: "job_2" } }] });
  });

  it("hides repeated persisted vacancies but keeps distinct URLs with the same title", async () => {
    const repeated = [
      { ...job("a", "Backend Developer"), jobUrl: "https://example.com/jobs/42?utm_source=search" },
      { ...job("b", "Backend Developer"), jobUrl: "https://example.com/jobs/42?utm_source=other" },
      { ...job("c", "Backend Developer"), jobUrl: "https://example.com/jobs/43" },
    ];
    const matching = new RecommendationService(
      { getProfile: vi.fn().mockResolvedValue(profile) },
      { listForRecommendationsBatch: vi.fn().mockResolvedValue(repeated) },
      { listJobIdsForUser: vi.fn().mockResolvedValue([]) },
      { listStatusesForUser: vi.fn().mockResolvedValue([]) },
    );
    const result = await matching.listForUser("user_1", 1, 20);
    expect(result.recommendations.map((item) => item.job.id)).toEqual(["a", "c"]);
    expect(result.total).toBe(2);
  });

  it("ranks a newly discovered DevOps job for a combined Backend and DevOps profile", async () => {
    const combined = { ...profile, headline: "Backend & DevOps Developer",
      skills: ["Node.js", "REST", "PostgreSQL", "Docker", "Kubernetes", "Jenkins", "Terraform", "GitHub Actions"],
      preferences: { targetRoles: ["Backend Developer", "DevOps Engineer"] } };
    const matching = new RecommendationService(
      { getProfile: vi.fn().mockResolvedValue(combined) },
      { listForRecommendationsBatch: vi.fn().mockResolvedValue([
        { ...job("backend", "Backend Developer"), description: "Node.js and PostgreSQL." },
        { ...job("devops", "DevOps Engineer"), description: "Docker, Kubernetes, Jenkins and Terraform." },
      ]) },
      { listJobIdsForUser: vi.fn().mockResolvedValue([]) },
      { listStatusesForUser: vi.fn().mockResolvedValue([]) },
    );
    const result = await matching.listForUser("user_1", 1, 20);
    expect(result.recommendations.map((item) => item.job.id)).toContain("devops");
    expect(result.recommendations.find((item) => item.job.id === "devops")?.match.breakdown.skills.matched).toEqual(expect.arrayContaining(["Docker", "Kubernetes", "Jenkins", "Terraform"]));
  });

  it("includes an older relevant job beyond 500 candidates with stable pages", async () => {
    const recent = Array.from({ length: 501 }, (_, index) => job(`recent-${String(index).padStart(3, "0")}`, "Graphic Designer"));
    const olderMatch = job("older-backend", "Backend Engineer");
    const all = [...recent, olderMatch];
    const fetchBatch = vi.fn(async (_userId: string, limit: number, cursor?: string) => {
      const start = cursor ? all.findIndex((item) => item.id === cursor) + 1 : 0;
      return all.slice(start, start + limit);
    });
    const matching = new RecommendationService(
      { getProfile: vi.fn().mockResolvedValue(profile) },
      { listForRecommendationsBatch: fetchBatch },
      { listJobIdsForUser: vi.fn().mockResolvedValue([]) },
      { listStatusesForUser: vi.fn().mockResolvedValue([]) },
    );
    const first = await matching.listForUser("user_1", 1, 20);
    const second = await matching.listForUser("user_1", 2, 20);
    expect(first.recommendations[0].job.id).toBe("older-backend");
    expect(first.total).toBe(502);
    expect(second.recommendations).toHaveLength(20);
    expect(new Set([...first.recommendations, ...second.recommendations].map((item) => item.job.id)).size).toBe(40);
    expect(fetchBatch).toHaveBeenCalledWith("user_1", 100, expect.any(String));
  });
});
