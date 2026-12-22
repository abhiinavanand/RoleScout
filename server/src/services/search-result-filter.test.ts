import { describe, expect, it } from "vitest";
import { jobSearchSchema } from "../types/jobs.js";
import { filterSearchJobs } from "./search-result-filter.js";

describe("Raipur search result accounting", () => {
  it("excludes unknown and incompatible seniority for strict scheduled searches", () => {
    const search = jobSearchSchema.parse({ query: "Backend Developer", location: "India", locationKind: "country",
      locationCountryCode: "IN", strictLocation: true, strictExperience: true, experienceLevel: "ENTRY_LEVEL" });
    const jobs = ["Junior Backend Developer", "Senior Backend Developer", "Backend Developer"].map((title, index) => ({
      title, externalId: String(index), companyName: "Acme", location: "India", jobUrl: `https://example.com/${index}`,
    }));
    const result = filterSearchJobs(jobs, search, "google");
    expect(result.jobs.map((job) => job.title)).toEqual(["Junior Backend Developer"]);
    expect(result.counts.experienceMismatch).toBe(2);
  });
  it("keeps distinct vacancies and counts every rejection stage", () => {
    const search = jobSearchSchema.parse({ query: "Backend Developer", location: "Raipur, India", locationKind: "city", locationCountryCode: "IN" });
    const base = { title: "Backend Developer", companyName: "Acme", location: "Raipur, Chhattisgarh" };
    const { jobs, counts } = filterSearchJobs([
      { ...base, externalId: "one", jobUrl: "https://example.com/jobs/one" },
      { ...base, externalId: "two", jobUrl: "https://example.com/jobs/two" },
      { ...base, externalId: "one", jobUrl: "https://example.com/jobs/one?utm_source=feed" },
      { ...base, externalId: "other-source", source: "linkedin", jobUrl: "https://example.com/jobs/one" },
      { ...base, externalId: "missing-url", jobUrl: "" },
      { ...base, externalId: "elsewhere", location: "Bilaspur, Chhattisgarh", jobUrl: "https://example.com/jobs/elsewhere" },
      { ...base, externalId: "us", location: "Raipur, United States", jobUrl: "https://example.com/jobs/us" },
      { ...base, externalId: "nearby", location: "Naya Raipur, Chhattisgarh", jobUrl: "https://example.com/jobs/nearby" },
    ], search, "google");

    expect(jobs.map((job) => job.externalId)).toEqual(["one", "two", "nearby"]);
    expect(jobs[0].provenance?.map((item) => item.source)).toEqual(["google", "linkedin"]);
    expect(counts).toEqual({ fetched: 8, invalidUrl: 1, duplicateSource: 1, duplicateListing: 1,
      remoteMismatch: 0, employmentMismatch: 0, countryMismatch: 1, cityMismatch: 1,
      keywordMismatch: 0, eligible: 3 });
  });

  it("does not apply a strict keyword filter to provider results", () => {
    const search = jobSearchSchema.parse({ query: "Backend Developer", location: "Raipur", locationKind: "city", locationCountryCode: "IN" });
    const result = filterSearchJobs([{ externalId: "one", title: "Software Engineer", companyName: "Acme", location: "Raipur, India", jobUrl: "https://example.com/one" }], search, "google");
    expect(result.jobs).toHaveLength(1);
    expect(result.counts.keywordMismatch).toBe(0);
  });
});
