import type { RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "../config/database.js";
import { AppError } from "../utils/errors.js";
import { JobRepository } from "../repositories/job-repository.js";
import { createJobProviderRegistry } from "../providers/job-search/provider-registry.js";
import { JobSearchService } from "../services/job-search-service.js";
import { jobSearchSchema, persistedJobFiltersSchema } from "../types/jobs.js";
import { enqueueJobDiscovery } from "../jobs/job-discovery-jobs.js";
import { MatchingService } from "../modules/matching/matching.service.js";
import { ResumeRepository } from "../repositories/resume-repository.js";
import { parseHistoricalSearchFilters } from "../services/search-filters.js";
import { ApplicationMaterialsService } from "../services/application-materials-service.js";
import { requireDiscoveryEnabled } from "../services/discovery-control.js";

const repository = new JobRepository(prisma);
const providerRegistry = createJobProviderRegistry();
const searchService = new JobSearchService(repository, providerRegistry.provider);
const matchingService = new MatchingService(new ResumeRepository(prisma), repository);
const materialsService = new ApplicationMaterialsService(new ResumeRepository(prisma), repository);
const idSchema = z.object({ id: z.string().min(1).max(100) });

function publicJob(job: {
  id: string; externalId: string; source: string; title: string; companyName: string; companyUrl: string | null; jobUrl: string;
  location: string | null; employmentType: string | null; workplaceType: string | null; description: string;
  salaryMin: number | null; salaryMax: number | null; salaryCurrency: string | null; salaryPeriod: string | null;
  postedAt: Date | null; expiresAt: Date | null; sourceUrl: string | null; createdAt: Date; updatedAt: Date;
}) {
  return job;
}

export const searchJobs: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    await requireDiscoveryEnabled();
    const input = jobSearchSchema.parse(request.body);
    if (input.providers?.some((provider) => !providerRegistry.capabilities.some((capability) => capability.provider === provider && capability.configured))) {
      throw new AppError(400, "UNKNOWN_JOB_PROVIDER", "A selected job provider is not configured.");
    }
    const rawIdempotencyKey = request.get("Idempotency-Key");
    const idempotencyKey = rawIdempotencyKey ? z.string().uuid().parse(rawIdempotencyKey) : undefined;
    const search = await searchService.createPendingSearch(request.user.id, input, idempotencyKey);
    if (["COMPLETED", "FAILED", "CANCELLED"].includes(search.processingStatus)) {
      response.status(202).json({ success: true, data: { searchId: search.id, processingStatus: search.processingStatus } });
      return;
    }
    const queueJob = await enqueueJobDiscovery({ searchId: search.id });
    response.status(202).json({ success: true, data: { searchId: search.id, processingStatus: search.processingStatus, jobId: queueJob.id } });
  } catch (error) {
    next(error);
  }
};

export const getProviderCapabilities: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const recentSearches = await repository.listSearches(request.user.id);
    const lastExecution = new Map<string, { status: string; resultCount: number; completedAt: Date | null }>();
    const executionSchema = z.object({ provider: z.string(), status: z.enum(["COMPLETED", "FAILED", "CANCELLED"]), resultCount: z.number().int().nonnegative() });
    for (const search of recentSearches) {
      if (!Array.isArray(search.providerExecutions)) continue;
      for (const value of search.providerExecutions) {
        const parsed = executionSchema.safeParse(value);
        if (parsed.success && !lastExecution.has(parsed.data.provider)) lastExecution.set(parsed.data.provider, { status: parsed.data.status, resultCount: parsed.data.resultCount, completedAt: search.processingCompletedAt ?? search.processingFailedAt });
      }
    }
    response.json({ success: true, data: { providers: providerRegistry.capabilities.map((capability) => ({ ...capability, lastExecution: lastExecution.get(capability.provider) ?? null })) } });
  } catch (error) { next(error); }
};

export const getSearchStatus: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const { id } = idSchema.parse(request.params);
    const search = await repository.findSearchForUser(id, request.user.id);
    if (!search) throw new AppError(404, "SEARCH_NOT_FOUND", "Search history entry not found.");
    const resultCount = await prisma.jobSearchResult.count({ where: { searchId: id } });
    response.json({ success: true, data: { id: search.id, location: search.location, processingStatus: search.processingStatus, processingErrorCode: search.processingErrorCode, createdAt: search.createdAt, processingStartedAt: search.processingStartedAt, processingCompletedAt: search.processingCompletedAt, resultCount, providerExecutions: search.providerExecutions ?? [] } });
  } catch (error) {
    next(error);
  }
};

export const getSearchResults: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const { id } = idSchema.parse(request.params);
    const { page, limit, source } = z.object({ page: z.coerce.number().int().min(1).max(100).default(1), limit: z.coerce.number().int().min(1).max(50).default(20), source: z.string().min(1).max(120).optional() }).parse(request.query);
    const search = await repository.findSearchForUser(id, request.user.id);
    if (!search) throw new AppError(404, "SEARCH_NOT_FOUND", "Search history entry not found.");
    const result = await repository.findSearchResults(id, page, limit, source);
    response.json({ success: true, data: { search: { id: search.id, query: search.query, location: search.location, filters: search.filters, processingStatus: search.processingStatus, processingErrorCode: search.processingErrorCode, providerExecutions: search.providerExecutions ?? [] }, jobs: result.jobs.map(publicJob), pagination: { page, limit, total: result.total, hasNextPage: page * limit < result.total } } });
  } catch (error) { next(error); }
};

export const listJobs: RequestHandler = async (request, response, next) => {
  try {
    const filters = persistedJobFiltersSchema.parse(request.query);
    const result = await repository.findMany(filters);
    response.json({ success: true, data: { jobs: result.jobs.map(publicJob), pagination: { page: filters.page, limit: filters.limit, total: result.total, hasNextPage: filters.page * filters.limit < result.total } } });
  } catch (error) {
    next(error);
  }
};

export const getJob: RequestHandler = async (request, response, next) => {
  try {
    const { id } = idSchema.parse(request.params);
    const job = await repository.findById(id);
    if (!job) throw new AppError(404, "JOB_NOT_FOUND", "Job not found.");
    response.json({ success: true, data: { job: publicJob(job) } });
  } catch (error) {
    next(error);
  }
};

export const getJobMatch: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const { id } = idSchema.parse(request.params);
    const match = await matchingService.matchJob(request.user.id, id);
    response.json({ success: true, data: match });
  } catch (error) {
    next(error);
  }
};

export const prepareApplicationMaterials: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const { id } = idSchema.parse(request.params);
    const materials = await materialsService.generate(request.user.id, id);
    response.json({ success: true, data: materials });
  } catch (error) { next(error); }
};

export const listSearches: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const searches = await repository.listSearches(request.user.id);
    const configuredProviders = new Set(providerRegistry.capabilities.filter((provider) => provider.configured).map((provider) => provider.provider));
    response.json({ success: true, data: { searches: searches.map(({ _count, ...search }) => {
      const historical = parseHistoricalSearchFilters(search.filters);
      const missingProvider = historical.filters.providers?.some((provider) => !configuredProviders.has(provider));
      return { ...search, ...historical, resultCount: _count.results, unsupportedFilters: missingProvider ? [...historical.unsupportedFilters, "unavailable providers"] : historical.unsupportedFilters };
    }) } });
  } catch (error) {
    next(error);
  }
};

export const deleteSearch: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const { id } = idSchema.parse(request.params);
    const deleted = await repository.deleteSearch(id, request.user.id);
    if (!deleted) throw new AppError(404, "SEARCH_NOT_FOUND", "Search history entry not found.");
    response.json({ success: true, data: { deleted: true } });
  } catch (error) {
    next(error);
  }
};

export const cancelSearch: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const { id } = idSchema.parse(request.params);
    const outcome = await repository.cancelSearch(id, request.user.id);
    if (outcome === "missing") throw new AppError(404, "SEARCH_NOT_FOUND", "Search not found.");
    response.json({ success: true, data: { cancelled: outcome === "cancelled" } });
  } catch (error) {
    next(error);
  }
};

export const cancelPendingSearches: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const cancelledCount = await repository.cancelPendingSearches(request.user.id);
    response.json({ success: true, data: { cancelledCount } });
  } catch (error) {
    next(error);
  }
};
