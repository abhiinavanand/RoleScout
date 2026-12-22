import { afterEach, describe, expect, it, vi } from "vitest";
import type { JobSearchProvider } from "./job-search-provider.js";
import { JobSearchOrchestrator } from "./job-search-orchestrator.js";
import { SerpApiJobSearchProvider } from "./serpapi-provider.js";
import { ApifyLinkedInJobSearchProvider } from "./apify-linkedin-provider.js";

const params = { query: "Engineer", location: "", page: 1, limit: 20 };
const settings = { maxConcurrentProviders: 2, maxProviderRequests: 3, requestTimeoutMs: 100, retryCount: 0 };
afterEach(() => vi.unstubAllGlobals());

function provider(source: string, searchJobs: JobSearchProvider["searchJobs"]): JobSearchProvider {
  return { source, searchJobs };
}

describe("multi-provider search orchestration", () => {
  it("publishes a fast provider before a slower provider finishes", async () => {
    let releaseSlow: (() => void) | undefined;
    const slowGate = new Promise<void>((resolve) => { releaseSlow = resolve; });
    const fast = provider("fast", async () => ({ jobs: [{ externalId: "first", title: "Engineer", companyName: "A", jobUrl: "https://example.com/first" }], hasNextPage: false }));
    const slow = provider("slow", async () => { await slowGate; return { jobs: [{ externalId: "second", title: "Engineer", companyName: "B", jobUrl: "https://example.com/second" }], hasNextPage: false }; });
    const published: string[] = [];
    let firstPublished: (() => void) | undefined;
    const first = new Promise<void>((resolve) => { firstPublished = resolve; });
    const running = new JobSearchOrchestrator([fast, slow], { ...settings, requestTimeoutMs: 1000 }).searchJobs(params, {
      onProviderOutcome: async (execution) => { published.push(execution.provider); firstPublished?.(); },
    });
    await first;
    expect(published).toEqual(["fast"]);
    releaseSlow?.();
    await running;
    expect(published).toEqual(["fast", "slow"]);
  });

  it("keeps fast results after another provider times out", async () => {
    const fast = provider("fast", async () => ({ jobs: [{ externalId: "first", title: "Engineer", companyName: "A", jobUrl: "https://example.com/first" }], hasNextPage: false }));
    const stalled = provider("stalled", async () => new Promise(() => undefined));
    const outcomes: string[] = [];
    const result = await new JobSearchOrchestrator([fast, stalled], { ...settings, requestTimeoutMs: 20 }).searchJobs(params, {
      onProviderOutcome: async (execution) => { outcomes.push(`${execution.provider}:${execution.status}`); },
    });
    expect(result.jobs.map((job) => job.externalId)).toEqual(["first"]);
    expect(outcomes).toContain("fast:COMPLETED");
    expect(outcomes).toContain("stalled:FAILED");
    expect(result.executions?.[1].errorCode).toBe("JOB_PROVIDER_TIMEOUT");
  });

  it("does not repeat a completed or interrupted paid provider on recovery", async () => {
    const completed = provider("completed", vi.fn().mockRejectedValue(new Error("must not repeat")));
    const paid: JobSearchProvider = { source: "paid", retrySafe: false, searchJobs: vi.fn().mockRejectedValue(new Error("must not repeat")) };
    const previous = [
      { provider: "completed", status: "COMPLETED" as const, resultCount: 1, durationMs: 10, attempts: 1, httpRequests: 1 },
      { provider: "paid", status: "RUNNING" as const, resultCount: 0, durationMs: 0, attempts: 0, httpRequests: 0, startedAt: new Date().toISOString() },
    ];
    const outcomes: string[] = [];
    const result = await new JobSearchOrchestrator([completed, paid], settings).searchJobs(params, {
      previousExecutions: previous,
      onProviderOutcome: async (execution) => { outcomes.push(`${execution.provider}:${execution.errorCode}`); },
    });
    expect(completed.searchJobs).not.toHaveBeenCalled();
    expect(paid.searchJobs).not.toHaveBeenCalled();
    expect(outcomes).toEqual(["paid:PROVIDER_INTERRUPTED"]);
    expect(result.executions).toMatchObject([{ status: "COMPLETED" }, { status: "FAILED", errorCode: "PROVIDER_INTERRUPTED" }]);
  });

  it("carries the shared request budget across a recovered worker attempt", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const completed = provider("completed", vi.fn().mockRejectedValue(new Error("must not repeat")));
    const retry = provider("retry", async (_params, options) => { await options?.request?.("https://example.com/retry"); return { jobs: [], hasNextPage: false }; });
    const previous = [
      { provider: "completed", status: "COMPLETED" as const, resultCount: 1, durationMs: 10, attempts: 1, httpRequests: 2 },
      { provider: "retry", status: "FAILED" as const, resultCount: 0, durationMs: 10, attempts: 1, httpRequests: 1 },
    ];
    const result = await new JobSearchOrchestrator([completed, retry], settings).searchJobs(params, { previousExecutions: previous });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.executions?.[1]).toMatchObject({ status: "FAILED", errorCode: "PROVIDER_BUDGET_EXCEEDED", httpRequests: 1 });
  });

  it("keeps successful results when another provider fails and records their source", async () => {
    const successful = provider("greenhouse", async () => ({ jobs: [{ externalId: "1", title: "Engineer", companyName: "Acme", jobUrl: "https://example.com/1" }], hasNextPage: false }));
    const failing = provider("adzuna", async () => { throw new Error("upstream unavailable"); });
    const result = await new JobSearchOrchestrator([successful, failing], settings).searchJobs(params);
    expect(result.jobs).toMatchObject([{ source: "greenhouse", externalId: "1" }]);
    expect(result.executions).toMatchObject([
      { provider: "greenhouse", status: "COMPLETED", resultCount: 1 },
      { provider: "adzuna", status: "FAILED", resultCount: 0, errorCode: "PROVIDER_REQUEST_FAILED" },
    ]);
  });

  it("bounds concurrent calls and request budget", async () => {
    let active = 0;
    let maximum = 0;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}")));
    const searchJobs: JobSearchProvider["searchJobs"] = vi.fn().mockImplementation(async (_params, options) => {
      active += 1;
      maximum = Math.max(maximum, active);
      try {
        await options?.request?.("https://example.com/jobs", { signal: options.signal });
        await new Promise((resolve) => setTimeout(resolve, 10));
        return { jobs: [], hasNextPage: false };
      } finally {
        active -= 1;
      }
    });
    const providers = ["one", "two", "three"].map((source) => provider(source, searchJobs));
    const result = await new JobSearchOrchestrator(providers, { ...settings, maxConcurrentProviders: 1, maxProviderRequests: 2 }).searchJobs(params);
    expect(maximum).toBe(1);
    expect(searchJobs).toHaveBeenCalledTimes(3);
    expect(result.executions?.[2]).toMatchObject({ status: "FAILED", errorCode: "PROVIDER_BUDGET_EXCEEDED" });
    expect(result.executions?.reduce((count, execution) => count + execution.httpRequests, 0)).toBe(2);
  });

  it("counts SerpAPI pages and retries as separate HTTP requests", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobs_results: [], serpapi_pagination: { next_page_token: "page-2" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobs_results: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const orchestrator = new JobSearchOrchestrator([new SerpApiJobSearchProvider("test-key")], { ...settings, maxProviderRequests: 3, requestTimeoutMs: 1000 });
    const result = await orchestrator.searchJobs(params);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.executions?.[0]).toMatchObject({ status: "COMPLETED", attempts: 1, httpRequests: 3 });
  });

  it("stops paginated provider calls at the shared request budget", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ jobs_results: [], serpapi_pagination: { next_page_token: "another" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const orchestrator = new JobSearchOrchestrator([new SerpApiJobSearchProvider("test-key")], { ...settings, maxProviderRequests: 1, requestTimeoutMs: 1000 });
    await expect(orchestrator.searchJobs(params)).rejects.toMatchObject({
      code: "ALL_JOB_PROVIDERS_FAILED",
      executions: [{ errorCode: "PROVIDER_BUDGET_EXCEEDED", httpRequests: 1 }],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("preserves fetched jobs and marks budget-limited coverage", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({
      jobs_results: [{ job_id: "one", title: "Engineer", company_name: "Acme", apply_options: [{ link: "https://example.com/one" }] }],
      serpapi_pagination: { next_page_token: "next" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await new JobSearchOrchestrator([new SerpApiJobSearchProvider("test-key")], { ...settings, maxProviderRequests: 1, requestTimeoutMs: 1000 }).searchJobs({ ...params, targetResults: 100 });
    expect(result.jobs).toHaveLength(1);
    expect(result.executions?.[0]).toMatchObject({ status: "COMPLETED", resultCount: 1, coverage: "BUDGET_LIMITED", httpRequests: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("counts Apify start, status polling and dataset retrieval", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "run-1", status: "RUNNING", defaultDatasetId: "data-1" } }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "run-1", status: "SUCCEEDED", defaultDatasetId: "data-1" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const apify = new ApifyLinkedInJobSearchProvider("owner~actor", "test-token", '{"query":"{{query}}"}', {
      id: "id", title: "title", company: "company", url: "url",
    }, 0.25);
    const result = await new JobSearchOrchestrator([apify], { ...settings, requestTimeoutMs: 1000 }).searchJobs(params);
    expect(result.executions?.[0]).toMatchObject({ attempts: 1, httpRequests: 3, status: "COMPLETED" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("maps the selected LinkedIn location and numeric depth into Actor input", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: { id: "run-1", status: "SUCCEEDED", defaultDatasetId: "data-1" } }))
      .mockResolvedValueOnce(Response.json([]));
    const apify = new ApifyLinkedInJobSearchProvider("curious_coder~linkedin-jobs-scraper", "test-token", '{"keywords":"{{query}}","location":"{{location}}","limitPerSource":"{{limit}}"}', {
      id: "id", title: "title", company: "companyName", url: "link",
    }, 0.25);
    await apify.searchJobs({ query: "Engineer", location: "Bengaluru, India", page: 1, limit: 20, targetResults: 50 }, { request });
    expect(JSON.parse(request.mock.calls[0][1].body as string)).toMatchObject({ keywords: "Engineer", location: "Bengaluru, India", limitPerSource: 50 });
  });

  it("preserves another provider's results after a timeout", async () => {
    const stalled = provider("stalled", async () => new Promise(() => undefined));
    const completed = provider("completed", async () => ({ jobs: [], hasNextPage: false }));
    const result = await new JobSearchOrchestrator([stalled, completed], { ...settings, requestTimeoutMs: 20 }).searchJobs(params);
    expect(result.executions).toMatchObject([
      { provider: "stalled", status: "FAILED", errorCode: "JOB_PROVIDER_TIMEOUT" },
      { provider: "completed", status: "COMPLETED" },
    ]);
  });

  it("rejects when all providers fail", async () => {
    const failing = provider("failed", async () => { throw new Error("offline"); });
    await expect(new JobSearchOrchestrator([failing], settings).searchJobs(params))
      .rejects.toMatchObject({ code: "ALL_JOB_PROVIDERS_FAILED" });
  });

  it("marks a started non-retry-safe provider as unrecoverable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}")));
    const paidProvider: JobSearchProvider = {
      source: "paid-provider", retrySafe: false,
      searchJobs: async (_params, options) => {
        await options?.request?.("https://example.com/paid-run", { signal: options.signal });
        throw new Error("status unavailable");
      },
    };
    await expect(new JobSearchOrchestrator([paidProvider], { ...settings, retryCount: 1 }).searchJobs(params))
      .rejects.toMatchObject({ nonRetryable: true, executions: [{ attempts: 1, httpRequests: 1 }] });
  });

  it("runs only selected configured providers", async () => {
    const first = provider("first", vi.fn().mockResolvedValue({ jobs: [], hasNextPage: false }));
    const second = provider("second", vi.fn().mockResolvedValue({ jobs: [], hasNextPage: false }));
    const orchestrator = new JobSearchOrchestrator([first, second], settings);
    const result = await orchestrator.searchJobs({ ...params, providers: ["second"] });
    expect(result.executions?.map((execution) => execution.provider)).toEqual(["second"]);
    expect(first.searchJobs).not.toHaveBeenCalled();
    expect(second.searchJobs).toHaveBeenCalledOnce();
    await expect(orchestrator.searchJobs({ ...params, providers: ["missing"] })).rejects.toMatchObject({ code: "UNKNOWN_JOB_PROVIDER" });
  });

  it("cancels a stalled provider request", async () => {
    const stalled = provider("stalled", async () => new Promise(() => undefined));
    const controller = new AbortController();
    const pending = new JobSearchOrchestrator([stalled], settings).searchJobs(params, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "SEARCH_CANCELLED" });
  });
});
