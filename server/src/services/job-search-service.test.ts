import { describe, expect, it, vi } from "vitest";
import { JobSearchService } from "./job-search-service.js";
import type { JobSearchProvider } from "../providers/job-search/job-search-provider.js";
import type { NormalizedJob } from "../types/jobs.js";
import { jobSearchSchema } from "../types/jobs.js";
import { JobSearchOrchestrator } from "../providers/job-search/job-search-orchestrator.js";
import type { ProviderExecution } from "../types/jobs.js";

describe("search session persistence", () => {
  it("publishes filtered results while another mocked provider is still running", async () => {
    let finishSlow: (() => void) | undefined;
    const slowGate = new Promise<void>((resolve) => { finishSlow = resolve; });
    let publishedFirst: (() => void) | undefined;
    const firstPublication = new Promise<void>((resolve) => { publishedFirst = resolve; });
    const search = { id: "progressive-search", query: "Engineer", location: "Bengaluru, India", filters: { page: 1, limit: 20, locationKind: "city", locationCountryCode: "IN" }, processingStatus: "PENDING", providerExecutions: [] as ProviderExecution[] };
    const results: Array<{ id: string; title: string; jobUrl: string }> = [];
    const replace = (execution: ProviderExecution) => { search.providerExecutions = [...search.providerExecutions.filter((item) => item.provider !== execution.provider), execution]; };
    const repository = {
      createSearch: async () => search,
      findSearchById: async () => search,
      claimSearch: async () => { search.processingStatus = "PROCESSING"; return true; },
      markSearchFailedIfClaimed: async () => false,
      releaseSearchClaim: async () => false,
      completeSearch: vi.fn(async () => []),
      recordProviderStarted: async (_id: string, _attempt: string, execution: ProviderExecution) => { replace(execution); return true; },
      publishProviderOutcome: async (_id: string, _attempt: string, execution: ProviderExecution, jobs: NormalizedJob[]) => {
        replace(execution);
        for (const job of jobs) results.push({ id: job.externalId, title: job.title, jobUrl: job.jobUrl });
        if (execution.provider === "fast") publishedFirst?.();
        return jobs.length;
      },
      finishProgressiveSearch: async () => { search.processingStatus = "COMPLETED"; return true; },
      findSearchResults: async () => ({ jobs: [...results] }),
    };
    const provider = new JobSearchOrchestrator([
      { source: "fast", searchJobs: async () => ({ jobs: [
        { externalId: "india", title: "Engineer", companyName: "A", location: "Bengaluru, India", jobUrl: "https://example.com/india" },
        { externalId: "us", title: "Engineer", companyName: "A", location: "New York, USA", jobUrl: "https://example.com/us" },
      ], hasNextPage: false }) },
      { source: "slow", searchJobs: async () => { await slowGate; return { jobs: [{ externalId: "second", title: "Engineer", companyName: "B", location: "Bengaluru, India", jobUrl: "https://example.com/second" }], hasNextPage: false }; } },
    ], { maxConcurrentProviders: 2, maxProviderRequests: 5, requestTimeoutMs: 1000, retryCount: 0 });
    const processing = new JobSearchService(repository, provider).process(search.id);
    await firstPublication;
    expect(search.processingStatus).toBe("PROCESSING");
    expect(results.map((job) => job.id)).toEqual(["india"]);
    expect(search.providerExecutions.find((item) => item.provider === "fast")?.status).toBe("COMPLETED");
    expect(search.providerExecutions.find((item) => item.provider === "slow")?.status).toBe("RUNNING");
    finishSlow?.();
    await processing;
    expect(results.map((job) => job.id)).toEqual(["india", "second"]);
    expect(search.processingStatus).toBe("COMPLETED");
    expect(repository.completeSearch).not.toHaveBeenCalled();
  });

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


vi.mock("./discovery-control.js", () => ({ requireDiscoveryEnabled: async () => undefined, isDiscoveryEnabled: async () => true }));
