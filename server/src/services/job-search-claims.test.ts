import { describe, expect, it, vi } from "vitest";
import { JobSearchService } from "./job-search-service.js";
import type { JobSearchProvider } from "../providers/job-search/job-search-provider.js";
import type { NormalizedJob } from "../types/jobs.js";

function createSearchFixture(initialStatus: "PENDING" | "PROCESSING" | "COMPLETED" = "PENDING") {
  const state: { status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED"; attemptId: string | null; jobs: Array<{ id: string; title: string; jobUrl: string }> } = {
    status: initialStatus,
    attemptId: initialStatus === "PROCESSING" ? "interrupted-attempt" : null,
    jobs: initialStatus === "COMPLETED" ? [
      { id: "first", title: "First", jobUrl: "https://example.com/first" },
      { id: "second", title: "Second", jobUrl: "https://example.com/second" },
    ] : [],
  };
  const repository = {
    createSearch: async () => ({ id: "search-1", processingStatus: "PENDING" }),
    findSearchById: async () => ({ id: "search-1", query: "Engineer", location: null, filters: { page: 1, limit: 20 }, processingStatus: state.status }),
    claimSearch: async (_id: string, attemptId: string) => {
      if (state.status === "COMPLETED" || (state.status === "PROCESSING" && state.attemptId !== "interrupted-attempt")) return false;
      state.status = "PROCESSING";
      state.attemptId = attemptId;
      return true;
    },
    completeSearch: async (_id: string, attemptId: string, jobs: NormalizedJob[]) => {
      if (state.status !== "PROCESSING" || state.attemptId !== attemptId) return null;
      state.jobs = jobs.map((job) => ({ id: job.externalId, title: job.title, jobUrl: job.jobUrl }));
      state.status = "COMPLETED";
      state.attemptId = null;
      return state.jobs;
    },
    findSearchResults: async () => ({ jobs: state.jobs }),
    releaseSearchClaim: async (_id: string, attemptId: string) => {
      if (state.status !== "PROCESSING" || state.attemptId !== attemptId) return false;
      state.status = "PENDING";
      state.attemptId = null;
      return true;
    },
    markSearchFailedIfClaimed: async (_id: string, attemptId: string) => {
      if (state.status !== "PROCESSING" || state.attemptId !== attemptId) return false;
      state.status = "FAILED";
      state.attemptId = null;
      return true;
    },
  };
  return { state, repository };
}

const providerJob = { externalId: "new", title: "New", companyName: "Acme", jobUrl: "https://example.com/new" };

describe("search attempt ownership", () => {
  it("does not process or revive a search deleted during an attempt", async () => {
    const markSearchFailedIfClaimed = vi.fn().mockResolvedValue(false);
    const searchJobs = vi.fn();
    const repository = {
      createSearch: async () => ({ id: "search-1", processingStatus: "PENDING" }),
      claimSearch: async () => true,
      findSearchById: async () => null,
      markSearchFailedIfClaimed,
      releaseSearchClaim: async () => false,
      completeSearch: async () => null,
      findSearchResults: async () => ({ jobs: [] }),
    };
    await expect(new JobSearchService(repository, { source: "test", searchJobs }).process("search-1"))
      .rejects.toMatchObject({ code: "SEARCH_NOT_FOUND" });
    expect(searchJobs).not.toHaveBeenCalled();
    expect(markSearchFailedIfClaimed).toHaveBeenCalledTimes(1);
  });
  it("keeps transient attempts pending until the final worker attempt", async () => {
    const { state, repository } = createSearchFixture();
    const service = new JobSearchService(repository, { source: "test", searchJobs: async () => { throw new Error("temporary outage"); } });
    await expect(service.process("search-1", false)).rejects.toThrow("temporary outage");
    expect(state.status).toBe("PENDING");
    await expect(service.process("search-1", true)).rejects.toThrow("temporary outage");
    expect(state.status).toBe("FAILED");
  });
  it("returns completed results in their original order without calling the provider", async () => {
    const { state, repository } = createSearchFixture("COMPLETED");
    const searchJobs = vi.fn().mockRejectedValue(new Error("provider must not be called"));
    const provider: JobSearchProvider = { source: "test", searchJobs };
    const result = await new JobSearchService(repository, provider).process("search-1");
    expect(result.jobs).toEqual(state.jobs);
    expect(searchJobs).not.toHaveBeenCalled();
    expect(state.status).toBe("COMPLETED");
  });

  it("allows one concurrent owner and leaves completed membership unchanged on retry", async () => {
    const { state, repository } = createSearchFixture();
    let releaseProvider: ((value: { jobs: typeof providerJob[]; hasNextPage: false }) => void) | undefined;
    const searchJobs = vi.fn().mockImplementation(() => new Promise((resolve) => { releaseProvider = resolve; }));
    const service = new JobSearchService(repository, { source: "test", searchJobs });
    const first = service.process("search-1");
    const concurrentRetry = service.process("search-1");
    await vi.waitFor(() => expect(releaseProvider).toBeTypeOf("function"));
    releaseProvider?.({ jobs: [providerJob], hasNextPage: false });
    await first;
    await concurrentRetry;
    const completed = [...state.jobs];
    await service.process("search-1");
    expect(searchJobs).toHaveBeenCalledTimes(1);
    expect(state.jobs).toEqual(completed);
  });

  it("recovers an interrupted attempt and rejects its stale completion or failure", async () => {
    const { state, repository } = createSearchFixture("PROCESSING");
    const service = new JobSearchService(repository, { source: "test", searchJobs: async () => ({ jobs: [providerJob], hasNextPage: false }) });
    await service.process("search-1");
    expect(await repository.completeSearch("search-1", "interrupted-attempt", [])).toBeNull();
    expect(await repository.markSearchFailedIfClaimed("search-1", "interrupted-attempt")).toBe(false);
    expect(state.status).toBe("COMPLETED");
    expect(state.jobs.map((job) => job.id)).toEqual(["new"]);
  });
});


vi.mock("./discovery-control.js", () => ({ requireDiscoveryEnabled: async () => undefined, isDiscoveryEnabled: async () => true }));
