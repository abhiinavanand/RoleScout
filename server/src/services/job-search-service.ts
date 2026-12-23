import type { Prisma } from "@prisma/client";
import { prisma } from "../config/database.js";
import { JobRepository } from "../repositories/job-repository.js";
import { jobSearchSchema, parseProviderExecutions, type JobSearchParams, type NormalizedJob, type ProviderExecution } from "../types/jobs.js";
import { planJobSearch } from "./search-planner.js";
import { normalizeStoredSearchFilters, toStoredSearchFilters } from "./search-filters.js";
import type { JobSearchProvider } from "../providers/job-search/job-search-provider.js";
import { ProviderSearchError } from "../providers/job-search/job-search-orchestrator.js";
import { randomUUID } from "node:crypto";
import { AppError } from "../utils/errors.js";
import { resolveSearchLocation } from "./resolve-search-location.js";
import { filterSearchJobs } from "./search-result-filter.js";
import { isDiscoveryEnabled, requireDiscoveryEnabled } from "./discovery-control.js";

type JobSearchRepository = {
  createSearch: (userId: string, query: string, location: string | undefined, filters: Prisma.InputJsonValue, idempotencyKey?: string) => Promise<{ id: string; processingStatus: string }>;
  findSearchById: (id: string) => Promise<{ id: string; userId?: string; query: string; location: string | null; filters: Prisma.JsonValue; processingStatus: string; processingLeaseExpiresAt?: Date | null; providerExecutions?: Prisma.JsonValue | null } | null>;
  claimSearch: (id: string, attemptId: string) => Promise<boolean>;
  renewSearchClaim?: (id: string, attemptId: string) => Promise<boolean>;
  markSearchFailedIfClaimed: (id: string, attemptId: string, errorCode: string, executions?: ProviderExecution[]) => Promise<boolean>;
  releaseSearchClaim: (id: string, attemptId: string) => Promise<boolean>;
  completeSearch: (id: string, attemptId: string, jobs: NormalizedJob[], executions?: ProviderExecution[]) => Promise<Array<{ id: string; title: string; jobUrl: string }> | null>;
  recordProviderStarted?: (id: string, attemptId: string, execution: ProviderExecution) => Promise<boolean>;
  publishProviderOutcome?: (id: string, attemptId: string, execution: ProviderExecution, jobs: NormalizedJob[]) => Promise<number | null>;
  finishProgressiveSearch?: (id: string, attemptId: string, executions: ProviderExecution[]) => Promise<boolean>;
  findSearchResults: (id: string, page: number, limit: number) => Promise<{ jobs: Array<{ id: string; title: string; jobUrl: string }> }>;
};

export class JobSearchService {
  constructor(
    private readonly repository: JobSearchRepository = new JobRepository(prisma),
    private readonly provider: JobSearchProvider,
    private readonly renewalIntervalMs = 3_000,
  ) {}

  async search(userId: string, input: JobSearchParams): Promise<{ jobs: Array<{ id: string; title: string; jobUrl: string }>; page: number; limit: number; hasNextPage: boolean }> {
    const search = await this.createPendingSearch(userId, input);
    const result = await this.process(search.id);
    return result;
  }

  async createPendingSearch(userId: string, input: JobSearchParams, idempotencyKey?: string) {
    await requireDiscoveryEnabled();
    const plannedSearch = await resolveSearchLocation(userId, planJobSearch(jobSearchSchema.parse(input)));
    const filters: Prisma.InputJsonValue = toStoredSearchFilters(plannedSearch);
    return this.repository.createSearch(userId, plannedSearch.query, plannedSearch.location || undefined, filters, idempotencyKey);
  }

  async process(searchId: string, finalAttempt = true): Promise<{ jobs: Array<{ id: string; title: string; jobUrl: string }>; page: number; limit: number; hasNextPage: boolean }> {
    await requireDiscoveryEnabled();
    const attemptId = randomUUID();
    const claimed = await this.waitForClaim(searchId, attemptId);
    if (!claimed) return this.terminalSearch(searchId);
    const controller = new AbortController();
    let leaseFailure: Error | undefined;
    let renewalPending = false;
    const renewLease = async () => {
      if (renewalPending || !this.repository.renewSearchClaim) return;
      renewalPending = true;
      try {
        if (!await isDiscoveryEnabled()) {
          leaseFailure = new Error("Job discovery is paused.");
          controller.abort();
          return;
        }
        if (!await this.repository.renewSearchClaim(searchId, attemptId)) {
          leaseFailure = new Error("Search processing claim was lost.");
          controller.abort();
        }
      } catch {
        leaseFailure = new Error("Search processing claim could not be renewed.");
        controller.abort();
      } finally {
        renewalPending = false;
      }
    };
    const renewalTimer = setInterval(() => void renewLease(), this.renewalIntervalMs);
    try {
      const search = await this.repository.findSearchById(searchId);
      if (!search) throw new AppError(404, "SEARCH_NOT_FOUND", "Search not found.");
      if (search.processingStatus === "CANCELLED") return this.terminalSearch(searchId);
      const plannedSearch = jobSearchSchema.parse({
        query: search.query,
        location: search.location ?? "",
        ...normalizeStoredSearchFilters(search.filters),
      });
      const progressive = this.provider.supportsProgressiveResults && this.repository.recordProviderStarted && this.repository.publishProviderOutcome && this.repository.finishProgressiveSearch;
      const enrichedExecutions = new Map<string, ProviderExecution>();
      let publication = Promise.resolve();
      const serializePublication = <T>(action: () => Promise<T>): Promise<T> => {
        const next = publication.then(() => {
          if (controller.signal.aborted) throw new Error("Search processing claim was lost.");
          return action();
        });
        publication = next.then(() => undefined, () => undefined);
        return next;
      };
      const providerResult = await this.provider.searchJobs(plannedSearch, progressive ? {
        quotaContext: search.userId ? { userId: search.userId, searchId } : undefined,
        signal: controller.signal,
        previousExecutions: parseProviderExecutions(search.providerExecutions),
        onProviderStarted: async (execution) => {
          if (!await serializePublication(() => this.repository.recordProviderStarted!(searchId, attemptId, execution))) throw new Error("Search processing claim was lost.");
        },
        onProviderOutcome: async (execution, providerJobs) => {
          await requireDiscoveryEnabled();
          const normalizationStarted = Date.now();
          const { jobs: matchingJobs, counts } = filterSearchJobs(providerJobs, plannedSearch, this.provider.source);
          const normalizationMs = Date.now() - normalizationStarted;
          const rejectionCounts = {
            ...(counts.remoteMismatch ? { remoteMismatch: counts.remoteMismatch } : {}),
            ...(counts.employmentMismatch ? { employmentMismatch: counts.employmentMismatch } : {}),
            ...(counts.countryMismatch ? { countryMismatch: counts.countryMismatch } : {}),
            ...(counts.cityMismatch ? { cityMismatch: counts.cityMismatch } : {}),
          };
          const enriched: ProviderExecution = {
            ...execution,
            eligibleCount: counts.eligible,
            ...(Object.keys(rejectionCounts).length ? { rejectionCounts } : {}),
          };
          enrichedExecutions.set(execution.provider, enriched);
          const persistenceStarted = Date.now();
          const added = await serializePublication(() => this.repository.publishProviderOutcome!(searchId, attemptId, enriched, matchingJobs));
          if (added === null) throw new Error("Search processing claim was lost.");
          console.info(JSON.stringify({ event: "job_search_provider_published", searchId, provider: execution.provider, status: execution.status, ...counts, alreadyAssociated: matchingJobs.length - added, uniqueAdded: added, providerMs: execution.durationMs, normalizationMs, persistenceMs: Date.now() - persistenceStarted }));
        },
      } : { signal: controller.signal, quotaContext: search.userId ? { userId: search.userId, searchId } : undefined });
      await requireDiscoveryEnabled();
      if (leaseFailure) throw leaseFailure;
      if (progressive) {
        const finalExecutions = (providerResult.executions ?? []).map((execution) => enrichedExecutions.get(execution.provider) ?? execution);
        if (!await this.repository.finishProgressiveSearch!(searchId, attemptId, finalExecutions)) return this.terminalSearch(searchId);
        const result = await this.repository.findSearchResults(searchId, 1, plannedSearch.limit);
        return { jobs: result.jobs, page: 1, limit: plannedSearch.limit, hasNextPage: false };
      }
      const { jobs: matchingJobs } = filterSearchJobs(providerResult.jobs, plannedSearch, this.provider.source);
      const jobs = await this.repository.completeSearch(searchId, attemptId, matchingJobs, providerResult.executions);
      if (!jobs) return this.terminalSearch(searchId);
      return { jobs, page: 1, limit: plannedSearch.limit, hasNextPage: false };
    } catch (error) {
      const current = await this.repository.findSearchById(searchId);
      if (current?.processingStatus === "CANCELLED") return this.terminalSearch(searchId);
      if (!await isDiscoveryEnabled()) {
        await this.repository.releaseSearchClaim(searchId, attemptId);
        throw new AppError(503, "DISCOVERY_DISABLED", "Job discovery is currently paused.");
      }
      const permanent = (error instanceof AppError && [400, 401, 403, 404].includes(error.statusCode)) ||
        (error instanceof ProviderSearchError && error.nonRetryable);
      const executions = error instanceof ProviderSearchError ? error.executions : undefined;
      if (finalAttempt || permanent) await this.repository.markSearchFailedIfClaimed(searchId, attemptId, "JOB_DISCOVERY_FAILED", executions);
      else await this.repository.releaseSearchClaim(searchId, attemptId);
      throw error;
    } finally {
      clearInterval(renewalTimer);
    }
  }

  private async waitForClaim(searchId: string, attemptId: string): Promise<boolean> {
    const deadline = Date.now() + 210_000;
    while (Date.now() < deadline) {
      if (await this.repository.claimSearch(searchId, attemptId)) return true;
      const search = await this.repository.findSearchById(searchId);
      if (!search) throw new AppError(404, "SEARCH_NOT_FOUND", "Search not found.");
      if (["COMPLETED", "CANCELLED"].includes(search.processingStatus)) return false;
      const remainingLease = search.processingLeaseExpiresAt ? search.processingLeaseExpiresAt.getTime() - Date.now() : 0;
      await new Promise((resolve) => setTimeout(resolve, Math.min(2_000, Math.max(100, remainingLease))));
    }
    throw new Error("Search processing claim did not become available.");
  }

  private async terminalSearch(searchId: string) {
    const search = await this.repository.findSearchById(searchId);
    if (!search) throw new AppError(404, "SEARCH_NOT_FOUND", "Search not found.");
    if (!["COMPLETED", "CANCELLED"].includes(search.processingStatus)) throw new Error("Search is being processed by another worker.");
    const result = await this.repository.findSearchResults(searchId, 1, 50);
    return { jobs: result.jobs, page: 1, limit: 50, hasNextPage: false };
  }
}
