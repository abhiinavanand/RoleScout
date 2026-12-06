import { z } from "zod";
import type { JobSearchParams, ProviderJob, ProviderSearchResult } from "../../types/jobs.js";
import { AppError } from "../../utils/errors.js";
import type { JobSearchProvider, ProviderRequestOptions } from "./job-search-provider.js";

const boardIdentifierSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);

export const companyBoardSchema = z.object({
  provider: z.enum(["greenhouse", "lever", "ashby"]),
  boardId: boardIdentifierSchema,
  companyName: z.string().trim().min(1).max(100),
  region: z.enum(["global", "eu"]).optional(),
});
export type CompanyBoard = z.infer<typeof companyBoardSchema>;

const greenhouseResponseSchema = z.object({ jobs: z.array(z.object({
  id: z.number().int(), title: z.string(), absolute_url: z.string().url(),
  location: z.object({ name: z.string() }).optional(), content: z.string().optional(),
}).passthrough()) }).passthrough();

const leverResponseSchema = z.array(z.object({
  id: z.string(), text: z.string(), hostedUrl: z.string().url(), applyUrl: z.string().url().optional(),
  descriptionPlain: z.string().optional(),
  categories: z.object({ location: z.string().optional(), commitment: z.string().optional() }).optional(),
}).passthrough());

const ashbyResponseSchema = z.object({ jobs: z.array(z.object({
  title: z.string(), jobUrl: z.string().url(), applyUrl: z.string().url().optional(),
  location: z.string().optional(), workplaceType: z.string().optional(),
  employmentType: z.string().optional(), descriptionPlain: z.string().optional(),
  publishedAt: z.string().optional(), isListed: z.boolean().optional(),
}).passthrough()) }).passthrough();

async function fetchBoard(url: string, options: ProviderRequestOptions): Promise<unknown> {
  const response = await (options.request ?? fetch)(url, { headers: { Accept: "application/json" }, signal: options.signal });
  if (!response.ok) throw new AppError(response.status === 429 ? 429 : 502, "BOARD_PROVIDER_UNAVAILABLE", "A company job board is unavailable.");
  try {
    const body: unknown = await response.json();
    return body;
  } catch {
    throw new AppError(502, "BOARD_PROVIDER_INVALID_RESPONSE", "A company job board returned an invalid response.");
  }
}

function plainText(html: string | undefined): string {
  return (html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function relevant(job: ProviderJob, query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = `${job.title} ${job.description ?? ""}`.toLowerCase();
  return terms.every((term) => text.includes(term));
}

export class CompanyBoardProvider implements JobSearchProvider {
  readonly source: string;
  private readonly board: CompanyBoard;

  constructor(board: CompanyBoard) {
    this.board = companyBoardSchema.parse(board);
    this.source = `${this.board.provider}:${this.board.boardId}`;
  }

  async searchJobs(params: JobSearchParams, options: ProviderRequestOptions = {}): Promise<ProviderSearchResult> {
    const boardId = encodeURIComponent(this.board.boardId);
    let jobs: ProviderJob[];
    switch (this.board.provider) {
      case "greenhouse": {
        const response = greenhouseResponseSchema.parse(await fetchBoard(`https://boards-api.greenhouse.io/v1/boards/${boardId}/jobs?content=true`, options));
        jobs = response.jobs.map((job) => ({
          externalId: String(job.id), title: job.title, companyName: this.board.companyName,
          jobUrl: job.absolute_url, location: job.location?.name, description: plainText(job.content),
          sourceUrl: job.absolute_url,
        }));
        break;
      }
      case "lever": {
        const host = this.board.region === "eu" ? "api.eu.lever.co" : "api.lever.co";
        const response = leverResponseSchema.parse(await fetchBoard(`https://${host}/v0/postings/${boardId}?mode=json&limit=100`, options));
        jobs = response.map((job) => ({
          externalId: job.id, title: job.text, companyName: this.board.companyName,
          jobUrl: job.applyUrl ?? job.hostedUrl, location: job.categories?.location,
          employmentType: job.categories?.commitment, description: job.descriptionPlain,
          sourceUrl: job.hostedUrl,
        }));
        break;
      }
      case "ashby": {
        const response = ashbyResponseSchema.parse(await fetchBoard(`https://api.ashbyhq.com/posting-api/job-board/${boardId}`, options));
        jobs = response.jobs.filter((job) => job.isListed !== false).map((job) => ({
          externalId: job.jobUrl, title: job.title, companyName: this.board.companyName,
          jobUrl: job.applyUrl ?? job.jobUrl, location: job.location,
          workplaceType: job.workplaceType, employmentType: job.employmentType,
          description: job.descriptionPlain, postedAt: job.publishedAt, sourceUrl: job.jobUrl,
        }));
      }
    }
    const matches = jobs.filter((job) => relevant(job, params.query)).slice(0, params.limit);
    return { jobs: matches, total: matches.length, hasNextPage: false };
  }
}
