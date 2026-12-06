import { afterEach, describe, expect, it, vi } from "vitest";
import { AdzunaJobSearchProvider } from "./adzuna-provider.js";
import { ApifyLinkedInJobSearchProvider } from "./apify-linkedin-provider.js";

const params = { query: "Engineer", location: "London", page: 1, limit: 20 };
afterEach(() => vi.unstubAllGlobals());

describe("configured marketplace providers", () => {
  it("maps Adzuna results and validates the response", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ results: [{
      id: "42", title: "Engineer", redirect_url: "https://www.adzuna.co.uk/jobs/42",
      company: { display_name: "Acme" }, location: { display_name: "London" },
      description: "Build services", salary_min: 50000,
    }] }), { status: 200 })).mockResolvedValueOnce(new Response(JSON.stringify({ jobs: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new AdzunaJobSearchProvider("app-id", "test-key", "gb");
    expect((await provider.searchJobs(params)).jobs).toMatchObject([{ sourceUrl: "https://www.adzuna.co.uk/jobs/42", salaryMin: 50000 }]);
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.searchParams.get("what")).toBe("Engineer");
    expect(url.searchParams.get("where")).toBe("London");
    await expect(provider.searchJobs(params)).rejects.toMatchObject({ code: "ADZUNA_INVALID_RESPONSE" });
  });

  it("maps a configured Apify dataset without exposing its token in the URL", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "run-1", status: "RUNNING", defaultDatasetId: "dataset-1" } }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "run-1", status: "SUCCEEDED", defaultDatasetId: "dataset-1" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
      jobId: "abc", title: "Engineer", company: "Acme", url: "https://www.linkedin.com/jobs/view/abc", place: "London",
    }]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ApifyLinkedInJobSearchProvider("owner~actor", "private-test-token", '{"query":"{{query}}","location":"{{location}}","maxItems":{{limit}}}', {
      id: "jobId", title: "title", company: "company", url: "url", location: "place",
    }, 0.25);
    expect((await provider.searchJobs(params)).jobs).toMatchObject([{ externalId: "abc", companyName: "Acme", location: "London" }]);
    expect(fetchMock.mock.calls[0][0]).not.toContain("private-test-token");
    expect(fetchMock.mock.calls.map((call) => new URL(call[0] as string).pathname)).toEqual([
      "/v2/actors/owner~actor/runs", "/v2/actor-runs/run-1", "/v2/datasets/dataset-1/items",
    ]);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer private-test-token");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ query: "Engineer", maxItems: 100 });
  });

  it("rejects malformed Actor dataset rows", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "run-1", status: "SUCCEEDED", defaultDatasetId: "dataset-1" } }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ title: "Engineer" }]), { status: 200 })));
    const provider = new ApifyLinkedInJobSearchProvider("owner~actor", "token", '{"query":"{{query}}"}', {
      id: "id", title: "title", company: "company", url: "url",
    }, 0.25);
    await expect(provider.searchJobs(params)).rejects.toMatchObject({ code: "APIFY_INVALID_RESPONSE" });
  });

  it("aborts a running Actor when search is cancelled", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "run-1", status: "RUNNING", defaultDatasetId: "dataset-1" } }), { status: 201 }))
      .mockImplementationOnce((_url: string, init: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "run-1", status: "ABORTED", defaultDatasetId: "dataset-1" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ApifyLinkedInJobSearchProvider("owner~actor", "token", '{"query":"{{query}}"}', {
      id: "id", title: "title", company: "company", url: "url",
    }, 0.25);
    const pending = provider.searchJobs(params, { signal: controller.signal });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "SEARCH_CANCELLED" });
    expect(new URL(fetchMock.mock.calls[2][0] as string).pathname).toBe("/v2/actor-runs/run-1/abort");
  });
});
