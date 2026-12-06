import type { Prisma } from "@prisma/client";
import { prisma } from "../config/database.js";
import { JobRepository } from "../repositories/job-repository.js";
import { jobSearchSchema, type JobSearchParams, type NormalizedJob, type ProviderExecution } from "../types/jobs.js";
import { deduplicateAcrossProviders, deduplicateJobs, normalizeProviderJob } from "./job-normalizer.js";
import { planJobSearch } from "./search-planner.js";
import { normalizeStoredSearchFilters, toStoredSearchFilters } from "./search-filters.js";
import type { JobSearchProvider } from "../providers/job-search/job-search-provider.js";
import { ProviderSearchError } from "../providers/job-search/job-search-orchestrator.js";
import { randomUUID } from "node:crypto";
import { AppError } from "../utils/errors.js";
import { normalizeLocationAlias } from "./location-search-service.js";
import { resolveSearchLocation } from "./resolve-search-location.js";
import { jobLocationCountryCode } from "./job-location-country.js";

type JobSearchRepository = {
  createSearch: (userId: string, query: string, location: string | undefined, filters: Prisma.InputJsonValue) => Promise<{ id: string; processingStatus: string }>;
  findSearchById: (id: string) => Promise<{ id: string; query: string; location: string | null; filters: Prisma.JsonValue; processingStatus: string; processingLeaseExpiresAt?: Date | null } | null>;
  claimSearch: (id: string, attemptId: string) => Promise<boolean>;
  renewSearchClaim?: (id: string, attemptId: string) => Promise<boolean>;
  markSearchFailedIfClaimed: (id: string, attemptId: string, errorCode: string, executions?: ProviderExecution[]) => Promise<boolean>;
  releaseSearchClaim: (id: string, attemptId: string) => Promise<boolean>;
  completeSearch: (id: string, attemptId: string, jobs: NormalizedJob[], executions?: ProviderExecution[]) => Promise<Array<{ id: string; title: string; jobUrl: string }> | null>;
  findSearchResults: (id: string, page: number, limit: number) => Promise<{ jobs: Array<{ id: string; title: string; jobUrl: string }> }>;
};

export class JobSearchService {
  constructor(
    private readonly repository: JobSearchRepository = new JobRepository(prisma),
    private readonly provider: JobSearchProvider,
    private readonly renewalIntervalMs = 60_000,
  ) {}

  async search(userId: string, input: JobSearchParams): Promise<{ jobs: Array<{ id: string; title: string; jobUrl: string }>; page: number; limit: number; hasNextPage: boolean }> {
    const search = await this.createPendingSearch(userId, input);
    const result = await this.process(search.id);
    return result;
  }

  async createPendingSearch(userId: string, input: JobSearchParams) {
    const plannedSearch = await resolveSearchLocation(userId, planJobSearch(jobSearchSchema.parse(input)));
    const filters: Prisma.InputJsonValue = toStoredSearchFilters(plannedSearch);
    return this.repository.createSearch(userId, plannedSearch.query, plannedSearch.location || undefined, filters);
  }

  async process(searchId: string, finalAttempt = true): Promise<{ jobs: Array<{ id: string; title: string; jobUrl: string }>; page: number; limit: number; hasNextPage: boolean }> {
    const attemptId = randomUUID();
    const claimed = await this.waitForClaim(searchId, attemptId);
    if (!claimed) return this.completedSearch(searchId);
    const controller = new AbortController();
    let leaseFailure: Error | undefined;
    let renewalPending = false;
    const renewLease = async () => {
      if (renewalPending || !this.repository.renewSearchClaim) return;
      renewalPending = true;
      try {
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
      const plannedSearch = jobSearchSchema.parse({
        query: search.query,
        location: search.location ?? "",
        ...normalizeStoredSearchFilters(search.filters),
      });
      const providerResult = await this.provider.searchJobs(plannedSearch, { signal: controller.signal });
      if (leaseFailure) throw leaseFailure;
      const normalizedJobs = deduplicateAcrossProviders(deduplicateJobs(providerResult.jobs.map((job) => normalizeProviderJob(job, job.source ?? this.provider.source)).filter((job) => job.jobUrl)));
      const matchingJobs = normalizedJobs.filter((job) => {
        if (plannedSearch.remote && job.workplaceType !== "REMOTE") return false;
        if (plannedSearch.employmentType && job.employmentType !== plannedSearch.employmentType) return false;
        const listedCountry = jobLocationCountryCode(job.location ?? undefined);
        if (plannedSearch.locationCountryCode && listedCountry && listedCountry !== plannedSearch.locationCountryCode) return false;
        const requestedCity = plannedSearch.locationKind === "region" || plannedSearch.locationKind === "country" || plannedSearch.locationKind === "worldwide" || plannedSearch.locationKind === "custom"
          ? "" : normalizeLocationAlias(plannedSearch.location?.split(",")[0] ?? "").toLowerCase();
        if (requestedCity && requestedCity !== "remote" && !(plannedSearch.remote && job.workplaceType === "REMOTE")) {
          if (!job.location) return false;
          const actualLocation = normalizeLocationAlias(job.location).toLowerCase();
          if (!actualLocation.includes(requestedCity)) return false;
        }
        return true;
      });
      const jobs = await this.repository.completeSearch(searchId, attemptId, matchingJobs, providerResult.executions);
      if (!jobs) return this.completedSearch(searchId);
      return { jobs, page: 1, limit: plannedSearch.limit, hasNextPage: false };
    } catch (error) {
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
      if (search.processingStatus === "COMPLETED") return false;
      const remainingLease = search.processingLeaseExpiresAt ? search.processingLeaseExpiresAt.getTime() - Date.now() : 0;
      await new Promise((resolve) => setTimeout(resolve, Math.min(2_000, Math.max(100, remainingLease))));
    }
    throw new Error("Search processing claim did not become available.");
  }

  private async completedSearch(searchId: string) {
    const search = await this.repository.findSearchById(searchId);
    if (!search) throw new AppError(404, "SEARCH_NOT_FOUND", "Search not found.");
    if (search.processingStatus !== "COMPLETED") throw new Error("Search is being processed by another worker.");
    const result = await this.repository.findSearchResults(searchId, 1, 50);
    return { jobs: result.jobs, page: 1, limit: 50, hasNextPage: false };
  }
}
