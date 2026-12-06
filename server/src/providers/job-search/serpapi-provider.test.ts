import { describe, expect, it, vi } from "vitest";
import { SerpApiJobSearchProvider } from "./serpapi-provider.js";

describe("SerpApiJobSearchProvider", () => {
  it("accepts an explicit empty jobs array", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ jobs_results: [] }), { status: 200 })));
    const result = await new SerpApiJobSearchProvider("test-key").searchJobs({ query: "rare role", location: "", page: 1, limit: 20 });
    expect(result.jobs).toEqual([]);
    vi.unstubAllGlobals();
  });

  it("passes cancellation to the underlying request and stops pagination", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn().mockImplementation((_url: string, options: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);
    const pending = new SerpApiJobSearchProvider("test-key").searchJobs(
      { query: "backend", location: "", page: 1, limit: 20 }, { signal: controller.signal },
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "SEARCH_CANCELLED" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("accepts a documented successful empty search without jobs_results", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      search_metadata: { status: "Success" },
      search_information: { jobs_results_state: "Fully empty" },
      error: "Google hasn't returned any results for this query.",
    }), { status: 200 })));
    const result = await new SerpApiJobSearchProvider("test-key").searchJobs({ query: "rare role", location: "", page: 1, limit: 20 });
    expect(result.jobs).toEqual([]);
    vi.unstubAllGlobals();
  });

  it("rejects a successful response whose error lacks a fully empty result state", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      search_metadata: { status: "Success" }, error: "Unexpected provider response",
    }), { status: 200 })));
    await expect(new SerpApiJobSearchProvider("test-key").searchJobs({ query: "rare role", location: "", page: 1, limit: 20 }))
      .rejects.toMatchObject({ code: "JOB_PROVIDER_ERROR" });
    vi.unstubAllGlobals();
  });

  it("rejects a successful response without jobs_results", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ search_metadata: { status: "Success" } }), { status: 200 })));
    await expect(new SerpApiJobSearchProvider("test-key").searchJobs({ query: "backend", location: "", page: 1, limit: 20 }))
      .rejects.toMatchObject({ code: "JOB_PROVIDER_INVALID_RESPONSE" });
    vi.unstubAllGlobals();
  });
  it("follows bounded next-page tokens and stops repeated tokens", async () => {
    const responses = [
      { jobs_results: [{ job_id: "one", title: "One", company_name: "Acme", apply_options: [{ link: "https://example.com/1" }] }], serpapi_pagination: { next_page_token: "token-2" } },
      { jobs_results: [{ job_id: "two", title: "Two", company_name: "Acme", apply_options: [{ link: "https://example.com/2" }] }], serpapi_pagination: { next_page_token: "token-2" } },
    ];
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(responses[fetchMock.mock.calls.length - 1]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await new SerpApiJobSearchProvider("test-key").searchJobs({ query: "backend", location: "", page: 1, limit: 20 });
    expect(result.jobs.map((job) => job.externalId)).toEqual(["one", "two"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new URL(fetchMock.mock.calls[1][0] as string).searchParams.get("next_page_token")).toBe("token-2");
    vi.unstubAllGlobals();
  });
  it("normalizes a provider response into provider jobs", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      jobs_results: [{
        job_id: "job-1",
        title: "Backend Engineer",
        company_name: "Acme",
        location: "Remote",
        description: "Build APIs",
        apply_options: [{ link: "https://example.com/apply" }],
        detected_extensions: { work_from_home: true, schedule_type: "Full-time" },
      }],
      serpapi_pagination: { next: "https://serpapi.com/next" },
    }), { status: 200, headers: { "Content-Type": "application/json" } })));
    const result = await new SerpApiJobSearchProvider("test-key").searchJobs({ query: "backend", location: "", page: 1, limit: 20 });
    expect(result.jobs[0]).toMatchObject({ externalId: "job-1", title: "Backend Engineer", workplaceType: "Remote" });
    expect(result.hasNextPage).toBe(false);
    vi.unstubAllGlobals();
  });

  it("omits absent optional filters and forwards supplied filters", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobs_results: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobs_results: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await new SerpApiJobSearchProvider("test-key").searchJobs({
      query: "Backend Developer",
      location: "Banglore",
      remote: false,
      page: 1,
      limit: 20,
    });
    const withoutFilters = new URL(fetchMock.mock.calls[0][0] as string);
    expect(withoutFilters.searchParams.has("employment_type")).toBe(false);
    expect(withoutFilters.searchParams.has("experience_level")).toBe(false);

    await new SerpApiJobSearchProvider("test-key").searchJobs({
      query: "Backend Developer",
      location: "Banglore",
      employmentType: "FULL_TIME",
      experienceLevel: "MID_LEVEL",
      page: 1,
      limit: 20,
    });
    const withFilters = new URL(fetchMock.mock.calls[1][0] as string);
    expect(withFilters.searchParams.has("employment_type")).toBe(false);
    expect(withFilters.searchParams.get("q")).toContain("mid level");
    vi.unstubAllGlobals();
  });

  it("maps provider failures to safe application errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("rate limited", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new SerpApiJobSearchProvider("test-key").searchJobs({ query: "backend", location: "", page: 1, limit: 20 }))
      .rejects.toMatchObject({ statusCode: 429, code: "JOB_PROVIDER_RATE_LIMITED" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("logs the safe upstream error for rejected requests", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: "Unsupported `Banglore` location - location parameter.",
    }), { status: 400 })));

    await expect(new SerpApiJobSearchProvider("test-key").searchJobs({
      query: "Backend Developer",
      location: "Banglore",
      page: 1,
      limit: 20,
    })).rejects.toMatchObject({ code: "JOB_PROVIDER_ERROR", statusCode: 502 });

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Unsupported `Banglore` location"));
    expect(errorSpy).toHaveBeenCalledWith(expect.not.stringContaining("test-key"));
    errorSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("sends explicit Indian Google Jobs regional parameters and honors the requested depth", async () => {
    const request = vi.fn().mockImplementation(async () => {
      const page = request.mock.calls.length;
      return Response.json({
        jobs_results: [{ job_id: `job-${page}`, title: "Engineer", company_name: "Acme", apply_options: [{ link: `https://example.com/${page}` }] }],
        serpapi_pagination: { next_page_token: `page-${page + 1}` },
      });
    });
    vi.stubGlobal("fetch", request);
    const result = await new SerpApiJobSearchProvider("test-key").searchJobs({ query: "Engineer", location: "Bengaluru, India", locationCountryCode: "IN", page: 1, limit: 20, targetResults: 50 });
    expect(request).toHaveBeenCalledTimes(5);
    const url = new URL(request.mock.calls[0][0] as string);
    expect(url.searchParams.get("location")).toBe("Bengaluru, India");
    expect(url.searchParams.get("gl")).toBe("in");
    expect(url.searchParams.get("google_domain")).toBe("google.co.in");
    expect(url.searchParams.get("hl")).toBe("en");
    expect(result).toMatchObject({ coverage: "DEPTH_LIMITED", total: 5 });
    vi.unstubAllGlobals();
  });
});
