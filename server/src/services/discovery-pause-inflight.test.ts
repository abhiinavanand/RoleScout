import { describe, expect, it, vi } from "vitest";
import { JobSearchService } from "./job-search-service.js";

const policy = vi.hoisted(() => ({ enabled: true }));
vi.mock("./discovery-control.js", () => ({
  isDiscoveryEnabled: async () => policy.enabled,
  requireDiscoveryEnabled: async () => {
    if (!policy.enabled) throw new Error("Discovery paused.");
  },
}));

describe("discovery pause during processing", () => {
  it("aborts the provider and releases the claim without marking the search failed", async () => {
    let started: (() => void) | undefined;
    const providerStarted = new Promise<void>((resolve) => { started = resolve; });
    const repository = {
      createSearch: vi.fn(),
      findSearchById: async () => ({
        id: "search", query: "Engineer", location: null, filters: { page: 1, limit: 20 }, processingStatus: "PROCESSING",
      }),
      claimSearch: async () => true,
      renewSearchClaim: async () => true,
      markSearchFailedIfClaimed: vi.fn(async () => true),
      releaseSearchClaim: vi.fn(async () => true),
      completeSearch: vi.fn(async () => []),
      findSearchResults: async () => ({ jobs: [] }),
    };
    const provider = {
      source: "test",
      searchJobs: async (_params: unknown, options?: { signal?: AbortSignal }) => {
        started?.();
        await new Promise<void>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new Error("Aborted")), { once: true });
        });
        return { jobs: [], hasNextPage: false };
      },
    };
    const service = new JobSearchService(repository, provider, 10);
    const processing = service.process("search");
    await providerStarted;
    policy.enabled = false;
    try {
      await expect(processing).rejects.toMatchObject({ code: "DISCOVERY_DISABLED" });
      expect(repository.releaseSearchClaim).toHaveBeenCalledOnce();
      expect(repository.markSearchFailedIfClaimed).not.toHaveBeenCalled();
      expect(repository.completeSearch).not.toHaveBeenCalled();
    } finally {
      policy.enabled = true;
    }
  });
});
