import { z } from "zod";
import type { JobSearchParams, ProviderSearchResult } from "../../types/jobs.js";
import { AppError } from "../../utils/errors.js";
import type { JobSearchProvider, ProviderRequestOptions } from "./job-search-provider.js";

const responseSchema = z.object({
  results: z.array(z.object({
    id: z.union([z.string(), z.number()]), title: z.string(), redirect_url: z.string().url(),
    company: z.object({ display_name: z.string() }).optional(),
    location: z.object({ display_name: z.string() }).optional(),
    description: z.string().optional(), contract_time: z.string().optional(),
    salary_min: z.number().optional(), salary_max: z.number().optional(), created: z.string().optional(),
  }).passthrough()),
  count: z.number().optional(),
}).passthrough();

export class AdzunaJobSearchProvider implements JobSearchProvider {
  readonly source = "adzuna";

  constructor(
    private readonly appId: string,
    private readonly appKey: string,
    private readonly country: string,
  ) {
    if (!/^[a-z]{2}$/.test(country)) throw new Error("Adzuna country must be a two-letter code.");
  }

  async searchJobs(params: JobSearchParams, options: ProviderRequestOptions = {}): Promise<ProviderSearchResult> {
    if (params.locationCountryCode && params.locationCountryCode.toLowerCase() !== this.country) {
      throw new AppError(422, "ADZUNA_COUNTRY_UNSUPPORTED", "This Adzuna configuration searches one country only.");
    }
    const query = new URLSearchParams({
      app_id: this.appId,
      app_key: this.appKey,
      what: params.query,
      results_per_page: String(Math.min(50, params.limit)),
    });
    if (params.location && params.locationKind !== "worldwide") query.set("where", params.locationKind === "country" ? params.location : params.location.split(",")[0].trim());
    const response = await (options.request ?? fetch)(`https://api.adzuna.com/v1/api/jobs/${this.country}/search/1?${query}`, {
      headers: { Accept: "application/json" }, signal: options.signal,
    });
    if (!response.ok) throw new AppError(response.status === 429 ? 429 : 502, "ADZUNA_UNAVAILABLE", "Adzuna job search is unavailable.");
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new AppError(502, "ADZUNA_INVALID_RESPONSE", "Adzuna returned an invalid response.");
    }
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) throw new AppError(502, "ADZUNA_INVALID_RESPONSE", "Adzuna returned an invalid response.");
    const jobs = parsed.data.results.map((job) => ({
      externalId: String(job.id), title: job.title, companyName: job.company?.display_name ?? "Unknown company",
      jobUrl: job.redirect_url, location: job.location?.display_name, description: job.description,
      employmentType: job.contract_time, salaryMin: job.salary_min, salaryMax: job.salary_max,
      postedAt: job.created, sourceUrl: job.redirect_url,
    }));
    return { jobs, total: jobs.length, hasNextPage: false };
  }
}
