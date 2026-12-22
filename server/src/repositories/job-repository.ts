import { Prisma, type Job, type JobSearch, type PrismaClient } from "@prisma/client";
import { parseProviderExecutions, type NormalizedJob, type ProviderExecution } from "../types/jobs.js";
import { createHash } from "node:crypto";
import { jobIdentity } from "../services/job-normalizer.js";

async function upsertSearchJob(transaction: Prisma.TransactionClient, job: NormalizedJob): Promise<Job> {
  const { provenance, ...fields } = job;
  const persisted = await transaction.job.upsert({
    where: { source_externalId: { source: job.source, externalId: job.externalId } },
    create: fields as Prisma.JobCreateInput,
    update: { title: job.title, companyName: job.companyName, companyUrl: job.companyUrl, jobUrl: job.jobUrl, location: job.location, employmentType: job.employmentType, workplaceType: job.workplaceType, description: job.description, salaryMin: job.salaryMin, salaryMax: job.salaryMax, salaryCurrency: job.salaryCurrency, salaryPeriod: job.salaryPeriod, postedAt: job.postedAt, expiresAt: job.expiresAt, sourceUrl: job.sourceUrl, rawData: job.rawData ?? undefined },
  });
  const sources = provenance?.length ? provenance : [{ source: job.source, externalId: job.externalId, jobUrl: job.jobUrl }];
  await transaction.jobProvenance.createMany({ data: sources.map((origin) => ({ jobId: persisted.id, ...origin })), skipDuplicates: true });
  return persisted;
}

function replaceExecution(previous: unknown, execution: ProviderExecution): ProviderExecution[] {
  return [...parseProviderExecutions(previous).filter((item) => item.provider !== execution.provider), execution];
}

function interruptRunningExecutions(value: unknown): ProviderExecution[] {
  return parseProviderExecutions(value).map((execution) => execution.status === "RUNNING"
    ? { ...execution, status: "FAILED", errorCode: "PROVIDER_INTERRUPTED", durationMs: execution.startedAt ? Math.max(0, Date.now() - new Date(execution.startedAt).getTime()) : execution.durationMs }
    : execution);
}

function cancelRunningExecutions(value: unknown): ProviderExecution[] {
  return parseProviderExecutions(value).map((execution) => execution.status === "RUNNING"
    ? { ...execution, status: "CANCELLED", durationMs: execution.startedAt ? Math.max(0, Date.now() - new Date(execution.startedAt).getTime()) : execution.durationMs }
    : execution);
}

async function createSearchWithId(database: PrismaClient, data: { id: string; userId: string; query: string; location: string | undefined; filters: Prisma.InputJsonValue }): Promise<JobSearch> {
  try {
    return await database.jobSearch.create({ data });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    return database.jobSearch.findUniqueOrThrow({ where: { id: data.id } });
  }
}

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
        const persistedJob = await upsertSearchJob(transaction, job);
        persisted.push(persistedJob);
      }
      await transaction.jobSearchResult.deleteMany({ where: { searchId } });
      if (persisted.length) await transaction.jobSearchResult.createMany({ data: persisted.map((job, position) => ({ searchId, jobId: job.id, position })) });
      return persisted;
    }, { timeout: 20_000 });
  }

  async recordProviderStarted(searchId: string, attemptId: string, execution: ProviderExecution): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const search = await transaction.jobSearch.findUnique({ where: { id: searchId }, select: { providerExecutions: true } });
      if (!search) return false;
      const updated = await transaction.jobSearch.updateMany({
        where: { id: searchId, processingStatus: "PROCESSING", processingAttemptId: attemptId },
        data: { providerExecutions: replaceExecution(search.providerExecutions, execution) as Prisma.InputJsonValue },
      });
      return updated.count === 1;
    });
  }

  async publishProviderOutcome(searchId: string, attemptId: string, execution: ProviderExecution, jobs: NormalizedJob[]): Promise<number | null> {
    return this.database.$transaction(async (transaction) => {
      const search = await transaction.jobSearch.findUnique({ where: { id: searchId }, select: { providerExecutions: true } });
      if (!search) return null;
      const updated = await transaction.jobSearch.updateMany({
        where: { id: searchId, processingStatus: "PROCESSING", processingAttemptId: attemptId },
        data: { providerExecutions: replaceExecution(search.providerExecutions, execution) as Prisma.InputJsonValue },
      });
      if (updated.count === 0) return null;
      const existing = await transaction.jobSearchResult.findMany({ where: { searchId }, orderBy: { position: "asc" }, include: { job: true } });
      const byIdentity = new Map(existing.map((result) => [jobIdentity(result.job), result.jobId]));
      const associatedIds = new Set(existing.map((result) => result.jobId));
      let nextPosition = existing.length ? existing[existing.length - 1].position + 1 : 0;
      let added = 0;
      for (const job of jobs) {
        const identity = jobIdentity(job);
        const matchingId = byIdentity.get(identity);
        if (matchingId) {
          const sources = job.provenance?.length ? job.provenance : [{ source: job.source, externalId: job.externalId, jobUrl: job.jobUrl }];
          await transaction.jobProvenance.createMany({ data: sources.map((origin) => ({ jobId: matchingId, ...origin })), skipDuplicates: true });
          continue;
        }
        const persisted = await upsertSearchJob(transaction, job);
        byIdentity.set(identity, persisted.id);
        if (associatedIds.has(persisted.id)) continue;
        await transaction.jobSearchResult.create({ data: { searchId, jobId: persisted.id, position: nextPosition++ } });
        associatedIds.add(persisted.id);
        added += 1;
      }
      return added;
    }, { timeout: 20_000 });
  }

  async finishProgressiveSearch(searchId: string, attemptId: string, executions: ProviderExecution[]): Promise<boolean> {
    const result = await this.database.jobSearch.updateMany({
      where: { id: searchId, processingStatus: "PROCESSING", processingAttemptId: attemptId },
      data: { processingStatus: "COMPLETED", processingCompletedAt: new Date(), processingFailedAt: null, processingErrorCode: null, processingAttemptId: null, processingLeaseExpiresAt: null, providerExecutions: executions as Prisma.InputJsonValue },
    });
    return result.count === 1;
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

  listForRecommendationsBatch(userId: string, limit: number, cursor?: string): Promise<Job[]> {
    return this.database.job.findMany({
      where: { OR: [
        { searchResults: { some: { search: { userId } } } },
        { savedJobs: { some: { userId } } },
        { applications: { some: { userId } } },
      ] },
      orderBy: [{ createdAt: "desc" }, { postedAt: "desc" }, { id: "asc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit,
    });
  }

  createSearch(userId: string, query: string, location: string | undefined, filters: Prisma.InputJsonValue, idempotencyKey?: string): Promise<JobSearch> {
    if (idempotencyKey) {
      const id = `manual-${createHash("sha256").update(JSON.stringify({ userId, query, location, filters, idempotencyKey })).digest("hex")}`;
      return createSearchWithId(this.database, { id, userId, query, location, filters });
    }
    return this.database.jobSearch.create({ data: { userId, query, location, filters } });
  }

  async createProfileSearch(userId: string, query: string, location: string | undefined, filters: Prisma.InputJsonValue, now = new Date()): Promise<JobSearch> {
    // Reuse identical non-failed plans (including resume-triggered searches) within a six-hour window.
    const sixHoursAgo = new Date(now.getTime() - 6 * 60 * 60 * 1000);
    const recent = await this.database.jobSearch.findFirst({
      where: {
        userId,
        query,
        location: location ?? null,
        filters: { equals: filters },
        processingStatus: { in: ["PENDING", "PROCESSING", "COMPLETED"] },
        createdAt: { gte: sixHoursAgo },
      },
      orderBy: { createdAt: "desc" },
    });
    if (recent) return recent;
    const window = Math.floor(now.getTime() / (6 * 60 * 60 * 1000));
    let id = `profile-${createHash("sha256").update(JSON.stringify({ userId, query, location, filters, window })).digest("hex")}`;
    for (let revision = 0; revision < 20; revision++) {
      const search = await createSearchWithId(this.database, { id, userId, query, location, filters });
      if (!["CANCELLED", "FAILED"].includes(search.processingStatus)) return search;
      id = `profile-${createHash("sha256").update(`${id}:${search.processingCompletedAt?.toISOString() ?? search.processingFailedAt?.toISOString() ?? "terminal"}`).digest("hex")}`;
    }
    throw new Error("Too many repeated profile searches in this window.");
  }

  createResumeSearch(userId: string, resumeId: string, query: string, location: string | undefined, filters: Prisma.InputJsonValue): Promise<JobSearch> {
    return this.database.jobSearch.upsert({
      where: { sourceResumeId: resumeId },
      create: { userId, sourceResumeId: resumeId, query, location, filters },
      update: {},
    });
  }

  createResumeLocationSearch(userId: string, resumeId: string, query: string, location: string | undefined, filters: Prisma.InputJsonValue): Promise<JobSearch> {
    const identity = createHash("sha256").update(JSON.stringify({ resumeId, query, location, filters })).digest("hex");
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

  async markSearchFailedIfClaimed(id: string, attemptId: string, errorCode: string, executions?: ProviderExecution[]): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const search = await transaction.jobSearch.findUnique({ where: { id }, select: { providerExecutions: true } });
      if (!search) return false;
      const result = await transaction.jobSearch.updateMany({
        where: { id, processingStatus: "PROCESSING", processingAttemptId: attemptId },
        data: { processingStatus: "FAILED", processingFailedAt: new Date(), processingErrorCode: errorCode, processingAttemptId: null, processingLeaseExpiresAt: null, providerExecutions: interruptRunningExecutions(executions ?? search.providerExecutions) as Prisma.InputJsonValue },
      });
      return result.count === 1;
    });
  }

  async releaseSearchClaim(id: string, attemptId: string): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const search = await transaction.jobSearch.findUnique({ where: { id }, select: { providerExecutions: true } });
      if (!search) return false;
      const result = await transaction.jobSearch.updateMany({
        where: { id, processingStatus: "PROCESSING", processingAttemptId: attemptId },
        data: { processingStatus: "PENDING", processingAttemptId: null, processingLeaseExpiresAt: null, providerExecutions: interruptRunningExecutions(search.providerExecutions) as Prisma.InputJsonValue },
      });
      return result.count === 1;
    });
  }

  listSearches(userId: string): Promise<Array<JobSearch & { _count: { results: number } }>> {
    return this.database.jobSearch.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { _count: { select: { results: true } } },
    });
  }

  listPendingSearches(limit = 100): Promise<Array<Pick<JobSearch, "id">>> {
    return this.database.jobSearch.findMany({
      where: { processingStatus: "PENDING" },
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
  }

  async cancelSearch(id: string, userId: string): Promise<"cancelled" | "unchanged" | "missing"> {
    return this.database.$transaction(async (transaction) => {
      const search = await transaction.jobSearch.findFirst({ where: { id, userId }, select: { providerExecutions: true } });
      if (!search) return "missing";
      const result = await transaction.jobSearch.updateMany({
        where: { id, userId, processingStatus: { in: ["PENDING", "PROCESSING"] } },
        data: {
          processingStatus: "CANCELLED", processingCompletedAt: new Date(),
          processingAttemptId: null, processingLeaseExpiresAt: null,
          providerExecutions: cancelRunningExecutions(search.providerExecutions) as Prisma.InputJsonValue,
        },
      });
      return result.count === 1 ? "cancelled" : "unchanged";
    });
  }

  async cancelPendingSearches(userId: string): Promise<number> {
    const searches = await this.database.jobSearch.findMany({
      where: { userId, processingStatus: { in: ["PENDING", "PROCESSING"] } }, select: { id: true },
    });
    let cancelled = 0;
    for (const search of searches) {
      if (await this.cancelSearch(search.id, userId) === "cancelled") cancelled++;
    }
    return cancelled;
  }

  async deleteSearch(id: string, userId: string): Promise<boolean> {
    const result = await this.database.jobSearch.deleteMany({ where: { id, userId } });
    return result.count > 0;
  }
}
