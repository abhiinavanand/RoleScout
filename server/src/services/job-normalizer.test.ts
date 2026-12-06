import { describe, expect, it } from "vitest";
import { deduplicateAcrossProviders, deduplicateJobs, normalizeProviderJob } from "./job-normalizer.js";

describe("job normalization", () => {
  it("normalizes whitespace and preserves missing values as null", () => {
    const job = normalizeProviderJob({
      externalId: "abc",
      title: "  Backend   Engineer ",
      companyName: " Acme ",
      jobUrl: "https://example.com/jobs/abc",
      description: " Build APIs ",
    }, "test");
    expect(job.title).toBe("Backend Engineer");
    expect(job.companyName).toBe("Acme");
    expect(job.location).toBeNull();
    expect(job.salaryMin).toBeNull();
  });

  it("deduplicates provider IDs and equivalent fallback fingerprints", () => {
    const first = normalizeProviderJob({ externalId: "abc", title: "Engineer", companyName: "Acme", location: "Remote", jobUrl: "https://example.com/a" }, "test");
    const sameId = { ...first, description: "updated" };
    const fallbackDuplicate = normalizeProviderJob({ externalId: "", title: "Engineer", companyName: "Acme", location: "Remote", jobUrl: "https://example.com/a" }, "test");
    const distinct = normalizeProviderJob({ externalId: "def", title: "Engineer", companyName: "Other", location: "Remote", jobUrl: "https://example.com/b" }, "test");
    expect(deduplicateJobs([first, sameId, fallbackDuplicate, distinct])).toHaveLength(2);
  });

  it("uses canonical employment and workplace values without guessing unknown labels", () => {
    const base = { externalId: "x", title: "Engineer", companyName: "Acme", jobUrl: "https://example.com/x" };
    expect(normalizeProviderJob({ ...base, employmentType: "Full-time", workplaceType: "Remote" }, "test")).toMatchObject({ employmentType: "FULL_TIME", workplaceType: "REMOTE" });
    expect(normalizeProviderJob({ ...base, employmentType: "FullTime" }, "ashby").employmentType).toBe("FULL_TIME");
    expect(normalizeProviderJob({ ...base, employmentType: "Parttime" }, "lever").employmentType).toBe("PART_TIME");
    expect(normalizeProviderJob({ ...base, employmentType: "Flexible", workplaceType: "Anywhere" }, "test")).toMatchObject({ employmentType: null, workplaceType: null });
  });

  it("deduplicates an exact cross-provider opening and retains both origins", () => {
    const first = normalizeProviderJob({ externalId: "a", title: "Engineer", companyName: "Acme", location: "Remote", jobUrl: "https://example.com/jobs/1?utm_source=board" }, "greenhouse:acme");
    const second = normalizeProviderJob({ externalId: "b", title: "Engineer", companyName: "Acme", location: "Remote", jobUrl: "https://example.com/jobs/1" }, "serpapi-google-jobs");
    const differentOpening = normalizeProviderJob({ externalId: "c", title: "Engineer", companyName: "Acme", location: "London", jobUrl: "https://example.com/jobs/1" }, "adzuna");
    const results = deduplicateAcrossProviders([first, second, differentOpening]);
    expect(results).toHaveLength(2);
    expect(results[0].provenance?.map((origin) => origin.source)).toEqual(["greenhouse:acme", "serpapi-google-jobs"]);
  });
});
