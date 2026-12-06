import { afterEach, describe, expect, it, vi } from "vitest";
import { CompanyBoardProvider } from "./company-board-provider.js";

const params = { query: "Engineer", location: "", page: 1, limit: 20 };

afterEach(() => vi.unstubAllGlobals());

describe("configured company job boards", () => {
  it("maps a Greenhouse board and filters unrelated postings", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ jobs: [
      { id: 1, title: "Backend Engineer", absolute_url: "https://boards.greenhouse.io/acme/jobs/1", location: { name: "Remote" }, content: "<p>Build APIs</p>" },
      { id: 2, title: "Designer", absolute_url: "https://boards.greenhouse.io/acme/jobs/2" },
    ] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await new CompanyBoardProvider({ provider: "greenhouse", boardId: "acme", companyName: "Acme" }).searchJobs(params);
    expect(result.jobs).toMatchObject([{ externalId: "1", title: "Backend Engineer", description: "Build APIs", location: "Remote" }]);
    expect(fetchMock.mock.calls[0][0]).toContain("/boards/acme/jobs?content=true");
  });

  it("maps a Lever board in its configured region", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([{
      id: "lever-1", text: "Engineer", hostedUrl: "https://jobs.eu.lever.co/acme/lever-1",
      applyUrl: "https://jobs.eu.lever.co/acme/lever-1/apply", descriptionPlain: "Build services",
      categories: { location: "Berlin", commitment: "Fulltime" },
    }]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await new CompanyBoardProvider({ provider: "lever", boardId: "acme", companyName: "Acme", region: "eu" }).searchJobs(params);
    expect(result.jobs).toMatchObject([{ externalId: "lever-1", companyName: "Acme", location: "Berlin", jobUrl: "https://jobs.eu.lever.co/acme/lever-1/apply" }]);
    expect(fetchMock.mock.calls[0][0]).toContain("api.eu.lever.co");
  });

  it("maps listed Ashby postings and rejects malformed responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ jobs: [
      { title: "Engineer", jobUrl: "https://jobs.ashbyhq.com/acme/1", applyUrl: "https://jobs.ashbyhq.com/acme/1/apply", workplaceType: "Remote", isListed: true },
      { title: "Engineer", jobUrl: "https://jobs.ashbyhq.com/acme/2", isListed: false },
    ] }), { status: 200 })).mockResolvedValueOnce(new Response(JSON.stringify({ postings: [] }), { status: 200 })));
    const board = new CompanyBoardProvider({ provider: "ashby", boardId: "acme", companyName: "Acme" });
    expect((await board.searchJobs(params)).jobs).toMatchObject([{ workplaceType: "Remote", jobUrl: "https://jobs.ashbyhq.com/acme/1/apply" }]);
    await expect(board.searchJobs(params)).rejects.toThrow();
  });
});
