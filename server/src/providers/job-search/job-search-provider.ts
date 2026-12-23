import type { JobSearchParams, ProviderExecution, ProviderJob, ProviderSearchResult } from "../../types/jobs.js";

export type ProviderRequestOptions = {
  quotaContext?: { userId: string; searchId: string };
  signal?: AbortSignal;
  request?: (url: string, init?: RequestInit) => Promise<Response>;
  previousExecutions?: ProviderExecution[];
  onProviderStarted?: (execution: ProviderExecution) => Promise<void>;
  onProviderOutcome?: (execution: ProviderExecution, jobs: ProviderJob[]) => Promise<void>;
};

export interface JobSearchProvider {
  readonly source: string;
  readonly retrySafe?: boolean;
  readonly supportsProgressiveResults?: boolean;
  searchJobs(params: JobSearchParams, options?: ProviderRequestOptions): Promise<ProviderSearchResult>;
}
