import type { Job, JobSearch, Prisma, PrismaClient } from "@prisma/client";
import type { NormalizedJob, ProviderExecution } from "../types/jobs.js";
import { createHash } from "node:crypto";

export class JobRepository {
  constructor(private readonly database: PrismaClient) {}

  async upsertMany(jobs: NormalizedJob[]): Promise<Job[]> {
    const persistedJobs: Job[] = [];
    for (const job of jobs) {
      const { provenance: _provenance, ...fields } = job;
      const persistedJob = await this.database.job.upsert({
        where: { source_externalId: { source: job.source, externalId: job.externalId } },
        create: fields as Prisma.JobCreateInput,
        update: {
          title: job.title,
          companyName: job.companyName,
          companyUrl: job.companyUrl,
          jobUrl: job.jobUrl,
          location: job.location,
          employmentType: job.employmentType,
          workplaceType: job.workplaceType,
          description: job.description,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
          salaryCurrency: job.salaryCurrency,
          salaryPeriod: job.salaryPeriod,
          postedAt: job.postedAt,
          expiresAt: job.expiresAt,
          sourceUrl: job.sourceUrl,
          rawData: job.rawData ?? undefined,
        },
      });
      persistedJobs.push(persistedJob);
    }
    return persistedJobs;
  }

  findMany(filters: {
    keyword?: string;
    location?: string;
    workplaceType?: string;
    employmentType?: string;
    source?: string;
    page: number;
    limit: number;
  }): Promise<{ jobs: Job[]; total: number }> {
    const where: Prisma.JobWhereInput = {
      title: filters.keyword ? { contains: filters.keyword, mode: "insensitive" } : undefined,
      location: filters.location ? { contains: filters.location, mode: "insensitive" } : undefined,
      workplaceType: filters.workplaceType ? { equals: filters.workplaceType, mode: "insensitive" } : undefined,
      employmentType: filters.employmentType ? { equals: filters.employmentType, mode: "insensitive" } : undefined,
      source: filters.source ? { equals: filters.source, mode: "insensitive" } : undefined,
    };
    return Promise.all([
      this.database.job.findMany({ where, orderBy: [{ postedAt: "desc" }, { createdAt: "desc" }], skip: (filters.page - 1) * filters.limit, take: filters.limit }),
      this.database.job.count({ where }),
    ]).then(([jobs, total]) => ({ jobs, total }));
  }

  async completeSearch(searchId: string, attemptId: string, jobs: NormalizedJob[], executions: ProviderExecution[] = []): Promise<Job[] | null> {
    return this.database.$transaction(async (transaction) => {
      const completion = await transaction.jobSearch.updateMany({
        where: { id: searchId, processingStatus: "PROCESSING", processingAttemptId: attemptId },
        data: { processingStatus: "COMPLETED", processingCompletedAt: new Date(), processingFailedAt: null, processingErrorCode: null, processingAttemptId: null, processingLeaseExpiresAt: null, providerExecutions: executions as Prisma.InputJsonValue },
      });
      if (completion.count === 0) return null;
      const persisted: Job[] = [];
      for (const job of jobs) {
        const { provenance, ...fields } = job;
        const persistedJob = await transaction.job.upsert({
          where: { source_externalId: { source: job.source, externalId: job.externalId } },
          create: fields as Prisma.JobCreateInput,
          update: { title: job.title, companyName: job.companyName, companyUrl: job.companyUrl, jobUrl: job.jobUrl, location: job.location, employmentType: job.employmentType, workplaceType: job.workplaceType, description: job.description, salaryMin: job.salaryMin, salaryMax: job.salaryMax, salaryCurrency: job.salaryCurrency, salaryPeriod: job.salaryPeriod, postedAt: job.postedAt, expiresAt: job.expiresAt, sourceUrl: job.sourceUrl, rawData: job.rawData ?? undefined },
        });
        persisted.push(persistedJob);
        const sources = provenance?.length ? provenance : [{ source: job.source, externalId: job.externalId, jobUrl: job.jobUrl }];
        await transaction.jobProvenance.createMany({ data: sources.map((origin) => ({ jobId: persistedJob.id, ...origin })), skipDuplicates: true });
      }
      await transaction.jobSearchResult.deleteMany({ where: { searchId } });
      if (persisted.length) await transaction.jobSearchResult.createMany({ data: persisted.map((job, position) => ({ searchId, jobId: job.id, position })) });
      return persisted;
    }, { timeout: 20_000 });
  }

  async findSearchResults(searchId: string, page: number, limit: number, source?: string): Promise<{ jobs: Job[]; total: number }> {
    const where: Prisma.JobSearchResultWhereInput = { searchId, ...(source ? { job: { OR: [{ source }, { provenance: { some: { source } } }] } } : {}) };
    const [results, total] = await Promise.all([
      this.database.jobSearchResult.findMany({ where, orderBy: [{ position: "asc" }, { jobId: "asc" }], skip: (page - 1) * limit, take: limit, include: { job: { include: { provenance: true } } } }),
      this.database.jobSearchResult.count({ where }),
    ]);
    return { jobs: results.map((result) => result.job), total };
  }

  findById(id: string): Promise<Job | null> {
    return this.database.job.findUnique({ where: { id } });
  }

  listForRecommendations(limit: number): Promise<Job[]> {
    return this.database.job.findMany({ orderBy: [{ postedAt: "desc" }, { createdAt: "desc" }, { id: "asc" }], take: limit });
  }

  createSearch(userId: string, query: string, location: string | undefined, filters: Prisma.InputJsonValue): Promise<JobSearch> {
    return this.database.jobSearch.create({ data: { userId, query, location, filters } });
  }

  createResumeSearch(userId: string, resumeId: string, query: string, location: string | undefined, filters: Prisma.InputJsonValue): Promise<JobSearch> {
    return this.database.jobSearch.upsert({
      where: { sourceResumeId: resumeId },
      create: { userId, sourceResumeId: resumeId, query, location, filters },
      update: {},
    });
  }

  createResumeLocationSearch(userId: string, resumeId: string, query: string, location: string | undefined, filters: Prisma.InputJsonValue): Promise<JobSearch> {
    const identity = createHash("sha256").update(`${resumeId}\0${location ?? ""}`).digest("hex");
    const id = `auto-${identity}`;
    return this.database.jobSearch.upsert({ where: { id }, create: { id, userId, query, location, filters }, update: {} });
  }

  findSearchForUser(id: string, userId: string): Promise<JobSearch | null> {
    return this.database.jobSearch.findFirst({ where: { id, userId } });
  }

  findSearchById(id: string): Promise<JobSearch | null> {
    return this.database.jobSearch.findUnique({ where: { id } });
  }

  async claimSearch(id: string, attemptId: string, now = new Date()): Promise<boolean> {
    const result = await this.database.jobSearch.updateMany({
      where: { id, OR: [
        { processingStatus: { in: ["PENDING", "FAILED"] } },
        { processingStatus: "PROCESSING", OR: [{ processingLeaseExpiresAt: null }, { processingLeaseExpiresAt: { lt: now } }] },
      ] },
      data: { processingStatus: "PROCESSING", processingAttemptId: attemptId, processingLeaseExpiresAt: new Date(now.getTime() + 180_000), processingStartedAt: now, processingFailedAt: null, processingErrorCode: null },
    });
    return result.count === 1;
  }

  async renewSearchClaim(id: string, attemptId: string, now = new Date()): Promise<boolean> {
    const result = await this.database.jobSearch.updateMany({
      where: { id, processingStatus: "PROCESSING", processingAttemptId: attemptId },
      data: { processingLeaseExpiresAt: new Date(now.getTime() + 180_000) },
    });
    return result.count === 1;
  }

  async markSearchFailedIfClaimed(id: string, attemptId: string, errorCode: string, executions: ProviderExecution[] = []): Promise<boolean> {
    const result = await this.database.jobSearch.updateMany({
      where: { id, processingStatus: "PROCESSING", processingAttemptId: attemptId },
      data: { processingStatus: "FAILED", processingFailedAt: new Date(), processingErrorCode: errorCode, processingAttemptId: null, processingLeaseExpiresAt: null, providerExecutions: executions as Prisma.InputJsonValue },
    });
    return result.count === 1;
  }

  async releaseSearchClaim(id: string, attemptId: string): Promise<boolean> {
    const result = await this.database.jobSearch.updateMany({
      where: { id, processingStatus: "PROCESSING", processingAttemptId: attemptId },
      data: { processingStatus: "PENDING", processingAttemptId: null, processingLeaseExpiresAt: null },
    });
    return result.count === 1;
  }

  listSearches(userId: string): Promise<JobSearch[]> {
    return this.database.jobSearch.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 50 });
  }

  listPendingResumeSearches(limit = 100): Promise<Array<Pick<JobSearch, "id">>> {
    return this.database.jobSearch.findMany({
      where: { OR: [{ sourceResumeId: { not: null } }, { id: { startsWith: "auto-" } }], processingStatus: "PENDING" },
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
  }

  async deleteSearch(id: string, userId: string): Promise<boolean> {
    const result = await this.database.jobSearch.deleteMany({ where: { id, userId } });
    return result.count > 0;
  }
}
