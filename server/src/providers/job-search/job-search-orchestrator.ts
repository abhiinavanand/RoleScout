import type { JobSearchParams, ProviderExecution, ProviderJob, ProviderSearchResult } from "../../types/jobs.js";
import { AppError } from "../../utils/errors.js";
import type { JobSearchProvider } from "./job-search-provider.js";
import type { ProviderRateLimiter } from "./provider-rate-limiter.js";
import type { ProviderQuotaContext } from "../../services/provider-quota-service.js";
import { requireDiscoveryEnabled } from "../../services/discovery-control.js";

type OrchestratorOptions = {
  maxConcurrentProviders: number;
  maxProviderRequests: number;
  requestTimeoutMs: number;
  retryCount: number;
};

type ProviderUnitCosts = { serpapi: number; adzuna: number };

function requestCost(source: string, target: URL, method: string | undefined, apifyCap: number, costs?: ProviderUnitCosts) {
  if (/^(greenhouse|lever|ashby):[a-zA-Z0-9_-]+$/.test(source)) return { total: 0, apify: 0 };
  if (source === "apify-linkedin") {
    const start = method === "POST" && target.origin === "https://api.apify.com" && /^\/v2\/actors\/[^/]+\/runs$/.test(target.pathname);
    const read = (!method || method === "GET") && target.origin === "https://api.apify.com"
      && (/^\/v2\/actor-runs\/[a-zA-Z0-9_-]+$/.test(target.pathname) || /^\/v2\/datasets\/[a-zA-Z0-9_-]+\/items$/.test(target.pathname));
    if (!start && !read) throw new AppError(503, "PROVIDER_PRICING_UNAVAILABLE", "Provider pricing is not configured.");
    if (start && (!Number.isFinite(apifyCap) || apifyCap <= 0)) throw new AppError(503, "PROVIDER_PRICING_UNAVAILABLE", "Provider pricing is not configured.");
    return { total: start ? apifyCap : 0, apify: start ? apifyCap : 0 };
  }
  const cost = source === "serpapi-google-jobs" ? costs?.serpapi : source === "adzuna" ? costs?.adzuna : undefined;
  if (!cost || !Number.isFinite(cost) || cost < 0) throw new AppError(503, "PROVIDER_PRICING_UNAVAILABLE", "Provider pricing is not configured.");
  return { total: cost, apify: 0 };
}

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
  if (error instanceof AppError && ["PROVIDER_BUDGET_EXCEEDED", "PROVIDER_DAILY_QUOTA_EXCEEDED", "PROVIDER_QUOTA_UNAVAILABLE", "PROVIDER_PRICING_UNAVAILABLE", "DISCOVERY_DISABLED", "DISCOVERY_POLICY_UNAVAILABLE"].includes(error.code)) return false;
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
  readonly supportsProgressiveResults = true;

  constructor(
    private readonly providers: readonly JobSearchProvider[],
    private readonly settings: OrchestratorOptions = defaults,
    private readonly rateLimiter?: ProviderRateLimiter,
    private readonly reserveQuota?: (context: ProviderQuotaContext, chargeUsd: number, apifyChargeUsd: number) => Promise<void>,
    private readonly apifyChargeUsd = 0,
    private readonly unitCosts?: ProviderUnitCosts,
  ) {
    if (settings.maxConcurrentProviders < 1 || settings.maxProviderRequests < 1 || settings.requestTimeoutMs < 1 || settings.retryCount < 0) {
      throw new Error("Invalid provider orchestration limits.");
    }
  }

  async searchJobs(params: JobSearchParams, options: {
    quotaContext?: ProviderQuotaContext;
    signal?: AbortSignal;
    previousExecutions?: ProviderExecution[];
    onProviderStarted?: (execution: ProviderExecution) => Promise<void>;
    onProviderOutcome?: (execution: ProviderExecution, jobs: ProviderJob[]) => Promise<void>;
  } = {}): Promise<ProviderSearchResult> {
    const requested = params.providers ? new Set(params.providers) : null;
    const selected = requested ? this.providers.filter((provider) => requested.has(provider.source)) : this.providers;
    if (requested && selected.length !== requested.size) {
      throw new AppError(400, "UNKNOWN_JOB_PROVIDER", "A selected job provider is not configured.");
    }
    if (!selected.length) throw new AppError(503, "NO_JOB_PROVIDERS_CONFIGURED", "No job search provider is configured.");
    const jobsByProvider: ProviderJob[][] = Array.from({ length: selected.length }, () => []);
    const executions = new Map<number, ProviderExecution>();
    const previousExecutions = new Map(options.previousExecutions?.map((execution) => [execution.provider, execution]) ?? []);
    let nextIndex = 0;
    let requestsUsed = selected.reduce((total, provider) => total + (previousExecutions.get(provider.source)?.httpRequests ?? 0), 0);

    const worker = async () => {
      while (nextIndex < selected.length) {
        const index = nextIndex++;
        const provider = selected[index];
        const previous = previousExecutions.get(provider.source);
        if (previous?.status === "COMPLETED" || (provider.retrySafe === false && previous && (previous.status === "RUNNING" || previous.httpRequests > 0 || previous.errorCode === "PROVIDER_INTERRUPTED"))) {
          const execution: ProviderExecution = previous.status === "RUNNING"
            ? { ...previous, status: "FAILED", errorCode: "PROVIDER_INTERRUPTED", durationMs: Date.now() - new Date(previous.startedAt ?? Date.now()).getTime() }
            : previous;
          executions.set(index, execution);
          if (previous.status === "RUNNING") await options.onProviderOutcome?.(execution, []);
          continue;
        }
        const startedAt = Date.now();
        const startedAtIso = new Date(startedAt).toISOString();
        let attempts = previous?.attempts ?? 0;
        let httpRequests = previous?.httpRequests ?? 0;
        await options.onProviderStarted?.({ provider: provider.source, status: "RUNNING", resultCount: 0, durationMs: 0, attempts, httpRequests, startedAt: startedAtIso });
        try {
          if (options.signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
          const request = async (url: string, init: RequestInit = {}) => {
            const signal = init.signal ?? options.signal;
            const target = new URL(url);
            // Aborting an existing actor run must remain possible after cancellation
            // or quota exhaustion. This endpoint cannot start a new paid run.
            const isCleanup = provider.source === "apify-linkedin" && init.method === "POST"
              && target.origin === "https://api.apify.com" && /^\/v2\/actor-runs\/[a-zA-Z0-9_-]+\/abort$/.test(target.pathname);
            if (isCleanup) {
              httpRequests += 1;
              return fetch(url, { ...init, signal });
            }
            await requireDiscoveryEnabled();
            await this.rateLimiter?.acquire(provider.source, signal ?? undefined);
            if (signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
            if (requestsUsed >= this.settings.maxProviderRequests) {
              throw new AppError(429, "PROVIDER_BUDGET_EXCEEDED", "Job provider request budget was reached.");
            }
            // Claim the shared slot before awaiting the durable reservation.
            // Concurrent providers must not both observe the same remaining slot.
            requestsUsed += 1;
            if (this.reserveQuota) {
              if (!options.quotaContext) throw new AppError(503, "PROVIDER_QUOTA_UNAVAILABLE", "Provider quota cannot be verified.");
              const cost = requestCost(provider.source, target, init.method, this.apifyChargeUsd, this.unitCosts);
              await this.reserveQuota(options.quotaContext, cost.total, cost.apify);
            }
            await requireDiscoveryEnabled();
            if (signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
            httpRequests += 1;
            await options.onProviderStarted?.({ provider: provider.source, status: "RUNNING", resultCount: 0, durationMs: Date.now() - startedAt, attempts, httpRequests, startedAt: startedAtIso });
            await requireDiscoveryEnabled();
            if (signal?.aborted) throw new AppError(499, "SEARCH_CANCELLED", "Search was cancelled.");
            return fetch(url, { ...init, signal });
          };
          const providerParams = { ...params, targetResults: Math.ceil((params.targetResults ?? 100) / selected.length) };
          const result = await this.runProvider(provider, providerParams, () => { attempts += 1; }, request, options.signal);
          jobsByProvider[index] = result.jobs.map((job) => ({ ...job, source: provider.source }));
          const execution: ProviderExecution = { provider: provider.source, status: "COMPLETED", resultCount: result.jobs.length, durationMs: Date.now() - startedAt, attempts, httpRequests, startedAt: startedAtIso, coverage: result.coverage };
          executions.set(index, execution);
        } catch (error) {
          executions.set(index, {
            provider: provider.source,
            status: options.signal?.aborted ? "CANCELLED" : "FAILED",
            resultCount: 0,
            durationMs: Date.now() - startedAt,
            attempts,
            httpRequests,
            startedAt: startedAtIso,
            errorCode: errorCode(error),
          });
        }
        await options.onProviderOutcome?.(executions.get(index)!, jobsByProvider[index]);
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
      const nonRetryable = selected.some((provider, index) => provider.retrySafe === false && (orderedExecutions[index].httpRequests > 0 || orderedExecutions[index].errorCode === "PROVIDER_INTERRUPTED"));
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
