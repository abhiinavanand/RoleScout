import { describe, expect, it } from "vitest";
import { JobSearchService } from "./job-search-service.js";
import type { JobSearchProvider } from "../providers/job-search/job-search-provider.js";
import type { NormalizedJob } from "../types/jobs.js";
import { jobSearchSchema } from "../types/jobs.js";

describe("search session persistence", () => {
  it("does not associate explicitly US-located jobs with an India search", async () => {
    let associatedJobs: NormalizedJob[] = [];
    const repository = {
      createSearch: async () => ({ id: "search-1", processingStatus: "PENDING" }),
      findSearchById: async () => ({ id: "search-1", query: "Engineer", location: "India", filters: { locationKind: "country", locationCountryCode: "IN", page: 1, limit: 20 }, processingStatus: "PROCESSING" }),
      claimSearch: async () => true,
      markSearchFailedIfClaimed: async () => false,
      releaseSearchClaim: async () => false,
      findSearchResults: async () => ({ jobs: [] }),
      completeSearch: async (_id: string, _attemptId: string, jobs: NormalizedJob[]) => { associatedJobs = jobs; return []; },
    };
    const provider: JobSearchProvider = { source: "test", searchJobs: async () => ({ jobs: [
      { externalId: "india", title: "Engineer", companyName: "Acme", location: "Bengaluru, India", jobUrl: "https://example.com/in" },
      { externalId: "us", title: "Engineer", companyName: "Acme", location: "Remote - USA", workplaceType: "Remote", jobUrl: "https://example.com/us" },
    ], hasNextPage: false }) };
    await new JobSearchService(repository, provider).process("search-1");
    expect(associatedJobs.map((job) => job.externalId)).toEqual(["india"]);
  });
  it("rejects unsupported experience and employment filters", () => {
    expect(jobSearchSchema.safeParse({ query: "Engineer", experienceLevel: "UNKNOWN" }).success).toBe(false);
    expect(jobSearchSchema.safeParse({ query: "Engineer", employmentType: "Flexible" }).success).toBe(false);
  });
  it.each(["Bangalore", "Mumbai"])("keeps %s results within that city", async (city) => {
    let associatedJobs: NormalizedJob[] = [];
    const repository = {
      createSearch: async () => ({ id: "search-1", processingStatus: "PENDING" }),
      findSearchById: async () => ({ id: "search-1", query: "Backend Developer", location: city, filters: { page: 1, limit: 20 }, processingStatus: "PROCESSING" }),
      claimSearch: async () => true,
      markSearchFailedIfClaimed: async () => false,
      releaseSearchClaim: async () => false,
      findSearchResults: async () => ({ jobs: [] }),
      completeSearch: async (_id: string, _attemptId: string, jobs: NormalizedJob[]) => { associatedJobs = jobs; return jobs.map((job) => ({ id: job.externalId, title: job.title, jobUrl: job.jobUrl })); },
    };
    const provider: JobSearchProvider = { source: "test", searchJobs: async () => ({ jobs: [
      { externalId: "bangalore", title: "Backend Developer", companyName: "Acme", location: "Bengaluru, Karnataka", jobUrl: "https://example.com/bangalore" },
      { externalId: "mumbai", title: "Backend Developer", companyName: "Acme", location: "Mumbai, Maharashtra", jobUrl: "https://example.com/mumbai" },
    ], hasNextPage: false }) };
    await new JobSearchService(repository, provider).process("search-1");
    expect(associatedJobs.map((job) => job.externalId)).toEqual([city.toLowerCase()]);
  });
  it.each([
    [{ remote: true }, ["remote"]],
    [{ employmentType: "FULL_TIME" as const }, ["remote"]],
    [{ employmentType: "PART_TIME" as const }, ["onsite"]],
    [{ remote: true, employmentType: "PART_TIME" as const }, []],
  ])("filters provider jobs before associating them with a search", async (filters, expectedIds) => {
    let associatedJobs: NormalizedJob[] = [];
    const repository = {
      createSearch: async () => ({ id: "search-1", processingStatus: "PENDING" }),
      findSearchById: async () => ({ id: "search-1", query: "Engineer", location: null, filters: { ...filters, page: 1, limit: 20 }, processingStatus: "PROCESSING" }),
      claimSearch: async () => true,
      markSearchFailedIfClaimed: async () => false,
      releaseSearchClaim: async () => false,
      findSearchResults: async () => ({ jobs: [] }),
      completeSearch: async (_id: string, _attemptId: string, jobs: NormalizedJob[]) => { associatedJobs = jobs; return jobs.map((job) => ({ id: job.externalId, title: job.title, jobUrl: job.jobUrl })); },
    };
    const provider: JobSearchProvider = { source: "test", searchJobs: async () => ({ jobs: [
      { externalId: "remote", title: "Engineer", companyName: "Acme", jobUrl: "https://example.com/remote", workplaceType: "Remote", employmentType: "Full-time" },
      { externalId: "onsite", title: "Engineer", companyName: "Acme", jobUrl: "https://example.com/onsite", workplaceType: "On-site", employmentType: "Part-time" },
      { externalId: "remote", title: "Engineer", companyName: "Acme", jobUrl: "https://example.com/remote", workplaceType: "Remote", employmentType: "Full-time" },
    ], hasNextPage: false }) };
    await new JobSearchService(repository, provider).process("search-1");
    expect(associatedJobs.map((job) => job.externalId)).toEqual(expectedIds);
  });
});
