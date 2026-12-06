import type { JobSearchParams, ProviderSearchResult } from "../../types/jobs.js";

export type ProviderRequestOptions = {
  signal?: AbortSignal;
  request?: (url: string, init?: RequestInit) => Promise<Response>;
};

export interface JobSearchProvider {
  readonly source: string;
  readonly retrySafe?: boolean;
  searchJobs(params: JobSearchParams, options?: ProviderRequestOptions): Promise<ProviderSearchResult>;
}
