import type { JobSearchParams, ProviderExecution, ProviderJob, ProviderSearchResult } from "../../types/jobs.js";
import { AppError } from "../../utils/errors.js";
import type { JobSearchProvider } from "./job-search-provider.js";
import type { ProviderRateLimiter } from "./provider-rate-limiter.js";

type OrchestratorOptions = {
  maxConcurrentProviders: number;
  maxProviderRequests: number;
  requestTimeoutMs: number;
  retryCount: number;
};

const defaults: OrchestratorOptions = {
  maxConcurrentProviders: 2,
  maxProviderRequests: 6,
  requestTimeoutMs: 30_000,
  retryCount: 1,
};

export class ProviderSearchError extends AppError {
  constructor(public readonly executions: ProviderExecution[], public readonly nonRetryable: boolean) {
    super(502, "ALL_JOB_PROVIDERS_FAILED", "All configured job providers failed.");
  }
}

function errorCode(error: unknown): string {
  return error instanceof AppError ? error.code : "PROVIDER_REQUEST_FAILED";
}

function shouldRetry(error: unknown): boolean {
  if (error instanceof AppError && error.code === "PROVIDER_BUDGET_EXCEEDED") return false;
  return !(error instanceof AppError) || error.statusCode === 429 || error.statusCode >= 500;
}

function cancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
}

function requestWithDeadline(provider: JobSearchProvider, params: JobSearchParams, signal: AbortSignal, request: (url: string, init?: RequestInit) => Promise<Response>): Promise<ProviderSearchResult> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new AppError(504, "JOB_PROVIDER_TIMEOUT", "Job provider request timed out."));
    signal.addEventListener("abort", onAbort, { once: true });
    void Promise.resolve()
      .then(() => provider.searchJobs(params, { signal, request }))
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", onAbort));
  });
}

export class JobSearchOrchestrator implements JobSearchProvider {
  readonly source = "multi-provider";

  constructor(
    private readonly providers: readonly JobSearchProvider[],
    private readonly settings: OrchestratorOptions = defaults,
    private readonly rateLimiter?: ProviderRateLimiter,
  ) {
    if (settings.maxConcurrentProviders < 1 || settings.maxProviderRequests < 1 || settings.requestTimeoutMs < 1 || settings.retryCount < 0) {
      throw new Error("Invalid provider orchestration limits.");
    }
  }

  async searchJobs(params: JobSearchParams, options: { signal?: AbortSignal } = {}): Promise<ProviderSearchResult> {
    const requested = params.providers ? new Set(params.providers) : null;
    const selected = requested ? this.providers.filter((provider) => requested.has(provider.source)) : this.providers;
    if (requested && selected.length !== requested.size) {
      throw new AppError(400, "UNKNOWN_JOB_PROVIDER", "A selected job provider is not configured.");
    }
    if (!selected.length) throw new AppError(503, "NO_JOB_PROVIDERS_CONFIGURED", "No job search provider is configured.");
    const jobsByProvider: ProviderJob[][] = Array.from({ length: selected.length }, () => []);
    const executions = new Map<number, ProviderExecution>();
    let nextIndex = 0;
    let requestsUsed = 0;

    const worker = async () => {
      while (nextIndex < selected.length) {
        const index = nextIndex++;
        const provider = selected[index];
        const startedAt = Date.now();
        let attempts = 0;
        let httpRequests = 0;
        try {
          if (options.signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
          const request = async (url: string, init: RequestInit = {}) => {
            const signal = init.signal ?? options.signal;
            await this.rateLimiter?.acquire(provider.source, signal ?? undefined);
            if (signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
            if (requestsUsed >= this.settings.maxProviderRequests) {
              throw new AppError(429, "PROVIDER_BUDGET_EXCEEDED", "Job provider request budget was reached.");
            }
            requestsUsed += 1;
            httpRequests += 1;
            return fetch(url, { ...init, signal });
          };
          const providerParams = { ...params, targetResults: Math.ceil((params.targetResults ?? 100) / selected.length) };
          const result = await this.runProvider(provider, providerParams, () => { attempts += 1; }, request, options.signal);
          jobsByProvider[index] = result.jobs.map((job) => ({ ...job, source: provider.source }));
          executions.set(index, { provider: provider.source, status: "COMPLETED", resultCount: result.jobs.length, durationMs: Date.now() - startedAt, attempts, httpRequests, coverage: result.coverage });
        } catch (error) {
          executions.set(index, {
            provider: provider.source,
            status: options.signal?.aborted ? "CANCELLED" : "FAILED",
            resultCount: 0,
            durationMs: Date.now() - startedAt,
            attempts,
            httpRequests,
            errorCode: errorCode(error),
          });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(selected.length, this.settings.maxConcurrentProviders) }, worker));
    if (options.signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
    const orderedExecutions = selected.map((_, index) => {
      const execution = executions.get(index);
      if (!execution) throw new Error("Provider execution did not finish.");
      return execution;
    });
    if (orderedExecutions.every((execution) => execution.status === "FAILED")) {
      const nonRetryable = selected.some((provider, index) => provider.retrySafe === false && orderedExecutions[index].httpRequests > 0);
      throw new ProviderSearchError(orderedExecutions, nonRetryable);
    }
    const jobs = jobsByProvider.flat();
    return { jobs, hasNextPage: false, total: jobs.length, executions: orderedExecutions };
  }

  private async runProvider(provider: JobSearchProvider, params: JobSearchParams, beginAttempt: () => void, request: (url: string, init?: RequestInit) => Promise<Response>, signal?: AbortSignal): Promise<ProviderSearchResult> {
    for (let attempt = 0; attempt <= this.settings.retryCount; attempt += 1) {
      const timeout = AbortSignal.timeout(this.settings.requestTimeoutMs);
      const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        cancelled(requestSignal);
        beginAttempt();
        return await requestWithDeadline(provider, params, requestSignal, request);
      } catch (error) {
        if (signal?.aborted) throw error;
        if (provider.retrySafe === false || attempt === this.settings.retryCount || !shouldRetry(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
      }
    }
    throw new Error("Provider retry limit exceeded.");
  }
}
