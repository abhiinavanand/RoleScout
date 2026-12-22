import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { JobRepository } from "./job-repository.js";

describe("search result ownership and deletion", () => {
  it("scopes recommendation batches to a user's discovered, saved and tracked jobs", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new JobRepository({ job: { findMany } } as unknown as PrismaClient);
    await repository.listForRecommendationsBatch("user-1", 100, "last-job");
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [
        { searchResults: { some: { search: { userId: "user-1" } } } },
        { savedJobs: { some: { userId: "user-1" } } },
        { applications: { some: { userId: "user-1" } } },
      ] },
      cursor: { id: "last-job" }, skip: 1, take: 100,
    }));
  });
  it("claims only pending, failed, or expired processing searches", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const repository = new JobRepository({ jobSearch: { updateMany } } as unknown as PrismaClient);
    const now = new Date("2026-12-05T00:00:00.000Z");
    expect(await repository.claimSearch("search-1", "attempt-new", now)).toBe(true);
    const request = updateMany.mock.calls[0][0];
    expect(request.where.id).toBe("search-1");
    expect(request.where.OR).toContainEqual({ processingStatus: { in: ["PENDING", "FAILED"] } });
    expect(request.where.OR).toContainEqual({ processingStatus: "PROCESSING", OR: [{ processingLeaseExpiresAt: null }, { processingLeaseExpiresAt: { lt: now } }] });
    expect(request.data.processingAttemptId).toBe("attempt-new");
    expect(request.data.processingLeaseExpiresAt.getTime()).toBeGreaterThan(now.getTime());
  });

  it("makes a stale completion a no-op before touching jobs or associations", async () => {
    const upsert = vi.fn();
    const deleteMany = vi.fn();
    const transaction = { jobSearch: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) }, job: { upsert }, jobSearchResult: { deleteMany } };
    const database = { $transaction: async (operation: (client: typeof transaction) => Promise<unknown>) => operation(transaction) };
    const repository = new JobRepository(database as unknown as PrismaClient);
    expect(await repository.completeSearch("search-1", "stale-attempt", [])).toBeNull();
    expect(upsert).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("cannot mark a completed or newly claimed search failed from a stale attempt", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const transaction = { jobSearch: { findUnique: vi.fn().mockResolvedValue({ providerExecutions: [] }), updateMany } };
    const repository = new JobRepository({ $transaction: async (operation: (client: typeof transaction) => Promise<unknown>) => operation(transaction) } as unknown as PrismaClient);
    expect(await repository.markSearchFailedIfClaimed("search-1", "stale-attempt", "JOB_DISCOVERY_FAILED")).toBe(false);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "search-1", processingStatus: "PROCESSING", processingAttemptId: "stale-attempt" } }));
  });
  it("scopes search lookup to the authenticated user", async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const repository = new JobRepository({ jobSearch: { findFirst } } as unknown as PrismaClient);
    expect(await repository.findSearchForUser("search-1", "user-2")).toBeNull();
    expect(findFirst).toHaveBeenCalledWith({ where: { id: "search-1", userId: "user-2" } });
  });

  it("pages only associations from the selected search in stored order", async () => {
    const findMany = vi.fn().mockResolvedValue([{ job: { id: "job-2" } }]);
    const count = vi.fn().mockResolvedValue(3);
    const repository = new JobRepository({ jobSearchResult: { findMany, count } } as unknown as PrismaClient);
    const result = await repository.findSearchResults("search-1", 2, 1);
    expect(result.total).toBe(3);
    expect(result.jobs[0].id).toBe("job-2");
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { searchId: "search-1" }, skip: 1, take: 1, orderBy: [{ position: "asc" }, { jobId: "asc" }] }));
    expect(count).toHaveBeenCalledWith({ where: { searchId: "search-1" } });
  });

  it("deletes only the owned search and relies on association cascade", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const repository = new JobRepository({ jobSearch: { deleteMany } } as unknown as PrismaClient);
    expect(await repository.deleteSearch("search-1", "user-1")).toBe(true);
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: "search-1", userId: "user-1" } });
  });

  it("leaves completed associations unchanged on a worker retry", async () => {
    const associations = new Map<string, number>();
    const transaction = {
      job: { upsert: vi.fn().mockResolvedValue({ id: "job-1" }) },
      jobProvenance: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
      jobSearchResult: {
        deleteMany: vi.fn().mockImplementation(async () => { associations.clear(); }),
        createMany: vi.fn().mockImplementation(async ({ data }: { data: Array<{ jobId: string; position: number }> }) => { for (const item of data) associations.set(item.jobId, item.position); }),
      },
      jobSearch: { updateMany: vi.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }) },
    };
    const database = { $transaction: async (operation: (client: typeof transaction) => Promise<unknown>) => operation(transaction) };
    const repository = new JobRepository(database as unknown as PrismaClient);
    const job = { externalId: "external-1", source: "provider", title: "Engineer", companyName: "Acme", companyUrl: null, jobUrl: "https://example.com/1", location: null, employmentType: null, workplaceType: null, description: "", salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null, postedAt: null, expiresAt: null, sourceUrl: null, rawData: null };
    await repository.completeSearch("search-1", "attempt-1", [job]);
    expect(await repository.completeSearch("search-1", "attempt-1", [])).toBeNull();
    expect([...associations]).toEqual([["job-1", 0]]);
    expect(transaction.jobSearchResult.deleteMany).toHaveBeenCalledTimes(1);
    expect(transaction.jobProvenance.createMany).toHaveBeenCalledTimes(1);
    expect(transaction.jobSearch.updateMany).toHaveBeenCalledTimes(2);
  });
});

describe("resume location search identities", () => {
  it("reuses the same search ID for the same resume and location", async () => {
    const upsert = vi.fn().mockImplementation(async ({ create }: { create: { id: string } }) => create);
    const repository = new JobRepository({ jobSearch: { upsert } } as unknown as PrismaClient);
    const first = await repository.createResumeLocationSearch("user-1", "resume-1", "Engineer", "London", { page: 1, limit: 20 });
    const second = await repository.createResumeLocationSearch("user-1", "resume-1", "Engineer", "London", { page: 1, limit: 20 });
    const other = await repository.createResumeLocationSearch("user-1", "resume-1", "Engineer", "Paris", { page: 1, limit: 20 });
    expect(first.id).toBe(second.id);
    expect(other.id).not.toBe(first.id);
    expect(upsert.mock.calls[0][0].update).toEqual({});
  });

  it("reuses a profile plan within six hours but separates roles and locations", async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const create = vi.fn().mockImplementation(async ({ data }: { data: { id: string } }) => data);
    const repository = new JobRepository({ jobSearch: { findFirst, create } } as unknown as PrismaClient);
    const when = new Date("2026-12-07T10:00:00Z");
    const first = await repository.createProfileSearch("user-1", "Backend Developer", "Raipur, India", { targetResults: 50 }, when);
    const same = await repository.createProfileSearch("user-1", "Backend Developer", "Raipur, India", { targetResults: 50 }, when);
    const otherRole = await repository.createProfileSearch("user-1", "DevOps Engineer", "Raipur, India", { targetResults: 50 }, when);
    const otherLocation = await repository.createProfileSearch("user-1", "Backend Developer", "Bengaluru, India", { targetResults: 50 }, when);
    expect(same.id).toBe(first.id);
    expect(otherRole.id).not.toBe(first.id);
    expect(otherLocation.id).not.toBe(first.id);

    findFirst.mockResolvedValueOnce({ id: "auto-existing", processingStatus: "COMPLETED" });
    const reused = await repository.createProfileSearch("user-1", "DevOps Engineer", "Raipur, India", { targetResults: 50 }, when);
    expect(reused.id).toBe("auto-existing");
  });
});
