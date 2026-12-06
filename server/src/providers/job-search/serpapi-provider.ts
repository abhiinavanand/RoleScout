import { z } from "zod";
import { env } from "../../config/env.js";
import type { JobSearchParams, ProviderJob, ProviderSearchResult } from "../../types/jobs.js";
import { AppError } from "../../utils/errors.js";
import type { JobSearchProvider, ProviderRequestOptions } from "./job-search-provider.js";

const serpApiResponseSchema = z.object({
  error: z.string().optional(),
  jobs_results: z.array(z.object({
    job_id: z.string().optional(),
    title: z.string().optional(),
    company_name: z.string().optional(),
    location: z.string().optional(),
    description: z.string().optional(),
    apply_options: z.array(z.object({ link: z.string().url().optional() })).optional(),
    share_link: z.string().url().optional(),
    detected_extensions: z.object({
      posted_at: z.string().optional(),
      schedule_type: z.string().optional(),
      work_from_home: z.boolean().optional(),
    }).optional(),
    extensions: z.array(z.string()).optional(),
    related_links: z.array(z.object({ link: z.string().url().optional() })).optional(),
  }).passthrough()),
  serpapi_pagination: z.object({ next_page_token: z.string().optional() }).optional(),
}).passthrough();

const emptySearchSchema = z.object({
  search_metadata: z.object({ status: z.literal("Success") }).passthrough(),
  search_information: z.record(z.string(), z.unknown()),
  error: z.string().min(1),
}).passthrough();

function isDocumentedEmptySearch(value: unknown): boolean {
  const parsed = emptySearchSchema.safeParse(value);
  if (!parsed.success || "jobs_results" in parsed.data) return false;
  return Object.entries(parsed.data.search_information)
    .some(([key, resultState]) => key.endsWith("_state") && resultState === "Fully empty");
}

export class SerpApiJobSearchProvider implements JobSearchProvider {
  readonly source = "serpapi-google-jobs";

  constructor(private readonly apiKey = env.JOB_SEARCH_API_KEY) {}

  private safeProviderMessage(message: string): string {
    return this.apiKey ? message.replaceAll(this.apiKey, "[REDACTED]") : message;
  }

  private async requestProvider(url: string, options: ProviderRequestOptions): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const requestSignal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000);
        const response = await (options.request ?? fetch)(url, { signal: requestSignal });
        if (attempt === 1 && (response.status === 429 || response.status >= 500)) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        return response;
      } catch (error) {
        if (options.signal?.aborted) throw error;
        if (error instanceof AppError && error.code === "PROVIDER_BUDGET_EXCEEDED") throw error;
        lastError = error;
        if (attempt === 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Provider request failed.");
  }

  async searchJobs(params: JobSearchParams, options: ProviderRequestOptions = {}): Promise<ProviderSearchResult> {
    if (!this.apiKey) {
      throw new AppError(503, "JOB_PROVIDER_NOT_CONFIGURED", "Job search is not configured. Add a job provider API key.");
    }
    const searchParams = new URLSearchParams({
      engine: "google_jobs",
      q: [params.query, params.remote ? "remote" : "", params.experienceLevel ? params.experienceLevel.replaceAll("_", " ").toLowerCase() : ""].filter(Boolean).join(" "),
      hl: "en",
      api_key: this.apiKey,
    });
    if (params.location) searchParams.set("location", params.location);
    if (params.locationCountryCode) {
      searchParams.set("gl", params.locationCountryCode.toLowerCase());
      if (params.locationCountryCode === "IN") searchParams.set("google_domain", "google.co.in");
    }
    const jobs: ProviderJob[] = [];
    const seenTokens = new Set<string>();
    const target = params.targetResults ?? 100;
    let coverage: ProviderSearchResult["coverage"] = "EXHAUSTED";
    for (let page = 0; page < Math.ceil(target / 10); page += 1) {
    if (options.signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
    let response: Response;
    try {
      response = await this.requestProvider(`https://serpapi.com/search.json?${searchParams.toString()}`, options);
    } catch (error) {
      if (options.signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
      if (error instanceof AppError && error.code === "PROVIDER_BUDGET_EXCEEDED") {
        if (jobs.length) return { jobs, hasNextPage: false, total: jobs.length, coverage: "BUDGET_LIMITED" };
        throw error;
      }
      console.error(JSON.stringify({
        event: "job_provider_request_failed",
        provider: this.source,
        keyPresent: true,
        query: params.query,
        location: params.location || undefined,
        page: params.page,
        error: this.safeProviderMessage(error instanceof Error ? error.message : "Unknown provider request error"),
      }));
      throw new AppError(502, "JOB_PROVIDER_UNAVAILABLE", "The job provider is temporarily unavailable.");
    }
    const responseBody = await response.text();
    let parsedResponse: z.infer<typeof serpApiResponseSchema> | undefined;
    let providerError: string | undefined;
    try {
      const responseData: unknown = JSON.parse(responseBody);
      const errorResult = z.object({ error: z.string() }).safeParse(responseData);
      providerError = errorResult.success ? errorResult.data.error : undefined;
      if (response.ok && isDocumentedEmptySearch(responseData)) {
        parsedResponse = { jobs_results: [] };
        providerError = undefined;
      } else if (!providerError && response.ok) {
        parsedResponse = serpApiResponseSchema.parse(responseData);
      }
    } catch {
      console.error(JSON.stringify({
        event: "job_provider_invalid_response",
        provider: this.source,
        status: response.status,
        keyPresent: true,
        query: params.query,
        location: params.location || undefined,
        page: params.page,
      }));
    }
    if (!response.ok || providerError) {
      console.error(JSON.stringify({
        event: "job_provider_rejected_request",
        provider: this.source,
        status: response.status,
        keyPresent: true,
        query: params.query,
        location: params.location || undefined,
        page: params.page,
        error: this.safeProviderMessage(providerError ?? response.statusText),
      }));
      if (response.status === 401 || response.status === 403) {
        throw new AppError(502, "JOB_PROVIDER_AUTH_FAILED", "The configured job provider rejected the request.");
      }
      if (response.status === 429) {
        throw new AppError(429, "JOB_PROVIDER_RATE_LIMITED", "The job provider rate limit was reached. Please try again later.");
      }
      throw new AppError(502, "JOB_PROVIDER_ERROR", "The job provider could not complete the search.");
    }
    if (!parsedResponse) {
      throw new AppError(502, "JOB_PROVIDER_INVALID_RESPONSE", "The job provider returned an invalid response.");
    }
    jobs.push(...parsedResponse.jobs_results.map((job): ProviderJob => {
      const jobUrl = job.apply_options?.find((option) => option.link)?.link ?? job.share_link ?? "";
      return {
        externalId: job.job_id ?? "",
        title: job.title ?? "",
        companyName: job.company_name ?? "",
        jobUrl,
        location: job.location,
        description: job.description,
        employmentType: job.detected_extensions?.schedule_type,
        workplaceType: job.detected_extensions?.work_from_home ? "Remote" : undefined,
        postedAt: job.detected_extensions?.posted_at,
        sourceUrl: job.related_links?.find((link) => link.link)?.link,
        rawData: {
          title: job.title,
          company_name: job.company_name,
          location: job.location,
          extensions: job.extensions,
        },
      };
    }));
    const nextToken = parsedResponse.serpapi_pagination?.next_page_token;
    if (jobs.length >= target) { coverage = "TARGET_REACHED"; break; }
    if (!nextToken) break;
    if (seenTokens.has(nextToken)) { coverage = "UNKNOWN"; break; }
    if (page === Math.ceil(target / 10) - 1) { coverage = "DEPTH_LIMITED"; break; }
    seenTokens.add(nextToken);
    searchParams.set("next_page_token", nextToken);
    }
    return { jobs, hasNextPage: false, total: jobs.length, coverage };
  }
}
