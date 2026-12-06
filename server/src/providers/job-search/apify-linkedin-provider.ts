import { z } from "zod";
import type { JobSearchParams, ProviderJob, ProviderSearchResult } from "../../types/jobs.js";
import { AppError } from "../../utils/errors.js";
import type { JobSearchProvider, ProviderRequestOptions } from "./job-search-provider.js";

export const apifyFieldMapSchema = z.object({
  id: z.string().min(1), title: z.string().min(1), company: z.string().min(1),
  url: z.string().min(1), location: z.string().optional(), description: z.string().optional(),
  employmentType: z.string().optional(), workplaceType: z.string().optional(),
  postedAt: z.string().optional(),
});
export type ApifyFieldMap = z.infer<typeof apifyFieldMapSchema>;

const datasetSchema = z.array(z.record(z.string(), z.unknown())).max(500);
const runSchema = z.object({ data: z.object({
  id: z.string().min(1),
  status: z.enum(["READY", "RUNNING", "SUCCEEDED", "FAILED", "TIMING-OUT", "TIMED-OUT", "ABORTING", "ABORTED"]),
  defaultDatasetId: z.string().min(1),
}).passthrough() }).passthrough();

function mappedString(item: Record<string, unknown>, field: string | undefined): string | undefined {
  if (!field) return undefined;
  const value = item[field];
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value !== "string" && typeof value !== "number") throw new Error(`Invalid Apify dataset field: ${field}`);
  return String(value);
}

export class ApifyLinkedInJobSearchProvider implements JobSearchProvider {
  readonly source = "apify-linkedin";
  readonly retrySafe = false;

  constructor(
    private readonly actorId: string,
    private readonly token: string,
    private readonly inputTemplate: string,
    private readonly fields: ApifyFieldMap,
    private readonly maxChargeUsd: number,
  ) {
    if (!/^[a-zA-Z0-9_~-]{1,100}$/.test(actorId)) throw new Error("Invalid Apify Actor ID.");
    if (!Number.isFinite(maxChargeUsd) || maxChargeUsd <= 0) throw new Error("Apify requires a positive per-run charge limit.");
    apifyFieldMapSchema.parse(fields);
  }

  async searchJobs(params: JobSearchParams, options: ProviderRequestOptions = {}): Promise<ProviderSearchResult> {
    let input: unknown;
    try {
      const interpolated = this.inputTemplate
        .replaceAll("{{query}}", JSON.stringify(params.query).slice(1, -1))
        .replaceAll("{{location}}", JSON.stringify(params.location).slice(1, -1))
        .replaceAll('"{{limit}}"', String(params.targetResults ?? 100))
        .replaceAll("{{limit}}", String(params.targetResults ?? 100));
      input = JSON.parse(interpolated);
    } catch {
      throw new AppError(503, "APIFY_INPUT_INVALID", "The Apify Actor input mapping is invalid.");
    }
    const inputResult = z.record(z.string(), z.unknown()).safeParse(input);
    if (!inputResult.success) throw new AppError(503, "APIFY_INPUT_INVALID", "The Apify Actor input mapping is invalid.");
    const request = options.request ?? fetch;
    const headers = { Accept: "application/json", Authorization: `Bearer ${this.token}` };
    const runOptions = new URLSearchParams({ timeoutSecs: "90", maxItems: String(params.targetResults ?? 100), maxTotalChargeUsd: String(this.maxChargeUsd) });
    let runId: string | undefined;
    let datasetId: string | undefined;
    let status: z.infer<typeof runSchema>["data"]["status"] | undefined;
    let body: unknown;
    try {
      const start = await request(`https://api.apify.com/v2/actors/${encodeURIComponent(this.actorId)}/runs?${runOptions}`, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(inputResult.data), signal: options.signal,
      });
      if (!start.ok) throw new AppError(start.status === 429 ? 429 : 502, "APIFY_UNAVAILABLE", "The configured Apify Actor is unavailable.");
      const started: unknown = await start.json();
      const run = runSchema.safeParse(started);
      if (!run.success) throw new AppError(502, "APIFY_INVALID_RESPONSE", "The Apify Actor returned an invalid run response.");
      runId = run.data.data.id;
      datasetId = run.data.data.defaultDatasetId;
      status = run.data.data.status;
      for (let poll = 0; poll < 12 && status !== "SUCCEEDED"; poll += 1) {
        if (status !== "READY" && status !== "RUNNING") break;
        const response = await request(`https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}?waitForFinish=8`, { headers, signal: options.signal });
        if (!response.ok) throw new AppError(response.status === 429 ? 429 : 502, "APIFY_UNAVAILABLE", "The Apify Actor run status is unavailable.");
        const checked: unknown = await response.json();
        const parsed = runSchema.safeParse(checked);
        if (!parsed.success || parsed.data.data.id !== runId) throw new AppError(502, "APIFY_INVALID_RESPONSE", "The Apify Actor returned an invalid run status.");
        status = parsed.data.data.status;
      }
      if (status !== "SUCCEEDED") throw new AppError(502, "APIFY_RUN_INCOMPLETE", "The Apify Actor did not complete successfully within the search limit.");
      const result = await request(`https://api.apify.com/v2/datasets/${encodeURIComponent(datasetId)}/items?limit=${params.targetResults ?? 100}&format=json`, { headers, signal: options.signal });
      if (!result.ok) throw new AppError(result.status === 429 ? 429 : 502, "APIFY_UNAVAILABLE", "The Apify Actor dataset is unavailable.");
      body = await result.json();
    } catch (error) {
      if (runId && status !== "SUCCEEDED") {
        try {
          await request(`https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}/abort`, { method: "POST", headers, signal: AbortSignal.timeout(5_000) });
        } catch {
          console.warn(JSON.stringify({ event: "apify_run_abort_failed", provider: this.source }));
        }
      }
      if (options.signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
      if (error instanceof AppError) throw error;
      throw new AppError(502, "APIFY_INVALID_RESPONSE", "The Apify Actor returned an invalid response.");
    }
    const parsed = datasetSchema.safeParse(body);
    if (!parsed.success) throw new AppError(502, "APIFY_INVALID_RESPONSE", "The Apify Actor returned an invalid response.");
    let jobs: ProviderJob[];
    try {
      jobs = parsed.data.map((item) => {
        const externalId = mappedString(item, this.fields.id);
        const title = mappedString(item, this.fields.title);
        const companyName = mappedString(item, this.fields.company);
        const jobUrl = mappedString(item, this.fields.url);
        if (!externalId || !title || !companyName || !jobUrl || !z.string().url().safeParse(jobUrl).success) throw new Error("Required Apify dataset fields are missing.");
        return {
          externalId, title, companyName, jobUrl,
          location: mappedString(item, this.fields.location),
          description: mappedString(item, this.fields.description),
          employmentType: mappedString(item, this.fields.employmentType),
          workplaceType: mappedString(item, this.fields.workplaceType),
          postedAt: mappedString(item, this.fields.postedAt),
        };
      });
    } catch {
      throw new AppError(502, "APIFY_INVALID_RESPONSE", "The Apify Actor returned an invalid response.");
    }
    return { jobs, total: jobs.length, hasNextPage: false, coverage: jobs.length >= (params.targetResults ?? 100) ? "TARGET_REACHED" : "UNKNOWN" };
  }
}
