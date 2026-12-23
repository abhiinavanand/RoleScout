import { isolatedTestDatabase } from "../test-support/isolated-databases.js";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { JobRepository } from "./job-repository.js";
import { JobSearchService } from "../services/job-search-service.js";
import type { NormalizedJob } from "../types/jobs.js";
import { AUTH_COOKIE_NAME, AuthService } from "../services/auth-service.js";
import { UserRepository } from "./user-repository.js";

const testDatabaseUrl = isolatedTestDatabase();
const database = testDatabaseUrl ? new PrismaClient({ datasources: { db: { url: testDatabaseUrl } } }) : null;
const repository = database ? new JobRepository(database) : null;
const testRunId = randomUUID();

function sampleJob(externalId: string): NormalizedJob {
  return {
    externalId, source: "phase21-postgres-test", title: externalId, companyName: "Test Company",
    companyUrl: null, jobUrl: `https://example.com/${externalId}`, location: null,
    employmentType: null, workplaceType: null, description: "Test role", salaryMin: null,
    salaryMax: null, salaryCurrency: null, salaryPeriod: null, postedAt: null, expiresAt: null,
    sourceUrl: null, rawData: null,
  };
}

describe.runIf(Boolean(testDatabaseUrl))("isolated PostgreSQL search processing", () => {
  let userId: string;

  beforeAll(async () => {
    if (!database) throw new Error("TEST_DATABASE_URL is required.");
    const user = await database.user.create({ data: { email: `phase21-${testRunId}@example.com`, name: "Phase 2.1 Test", passwordHash: "test-only" } });
    userId = user.id;
  });

  afterAll(async () => {
    if (!database) return;
    if (userId) await database.user.delete({ where: { id: userId } });
    await database.job.deleteMany({ where: { source: "phase21-postgres-test" } });
    await database.$disconnect();
  });

  async function createSearch() {
    if (!repository) throw new Error("TEST_DATABASE_URL is required.");
    return repository.createSearch(userId, "Engineer", undefined, { page: 1, limit: 20 });
  }

  it("includes manual searches in pending queue recovery", async () => {
    if (!repository) throw new Error("TEST_DATABASE_URL is required.");
    const manualSearch = await createSearch();
    const pending = await repository.listPendingSearches();
    expect(pending.map((search) => search.id)).toContain(manualSearch.id);
  });

  it("cancels a queued search without provider execution or recovery", async () => {
    if (!repository) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    expect(await repository.cancelSearch(search.id, "another-user")).toBe("missing");
    expect(await repository.cancelSearch(search.id, userId)).toBe("cancelled");
    expect(await repository.cancelSearch(search.id, userId)).toBe("unchanged");
    expect((await repository.listPendingSearches()).some((item) => item.id === search.id)).toBe(false);
    const provider = { source: "phase21-postgres-test", searchJobs: vi.fn() };
    const result = await new JobSearchService(repository, provider).process(search.id);
    expect(result.jobs).toEqual([]);
    expect(provider.searchJobs).not.toHaveBeenCalled();
    expect(await repository.claimSearch(search.id, "late-attempt")).toBe(false);
  });

  it("preserves published results and rejects late writes after running cancellation", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    expect(await repository.claimSearch(search.id, "active-attempt")).toBe(true);
    const published = sampleJob(`${testRunId}-partial`);
    const execution = { provider: "phase21-postgres-test", status: "COMPLETED" as const, resultCount: 1, durationMs: 1, attempts: 1, httpRequests: 1 };
    expect(await repository.publishProviderOutcome(search.id, "active-attempt", execution, [published])).toBe(1);
    const before = await database.jobSearchResult.findMany({ where: { searchId: search.id }, orderBy: { position: "asc" } });
    expect(await repository.cancelSearch(search.id, userId)).toBe("cancelled");
    expect(await repository.publishProviderOutcome(search.id, "active-attempt", execution, [sampleJob(`${testRunId}-late-cancelled`)])).toBeNull();
    expect(await repository.finishProgressiveSearch(search.id, "active-attempt", [execution])).toBe(false);
    expect(await repository.markSearchFailedIfClaimed(search.id, "active-attempt", "LATE_FAILURE")).toBe(false);
    expect(await repository.releaseSearchClaim(search.id, "active-attempt")).toBe(false);
    expect(await repository.claimSearch(search.id, "new-attempt")).toBe(false);
    expect(await database.jobSearchResult.findMany({ where: { searchId: search.id }, orderBy: { position: "asc" } })).toEqual(before);
    expect((await repository.findSearchResults(search.id, 1, 20)).jobs.map((job) => job.externalId)).toEqual([published.externalId]);
    expect(await database.job.count({ where: { externalId: `${testRunId}-late-cancelled` } })).toBe(0);
  });

  it("aborts an active provider after cancellation and does not retry it", async () => {
    if (!repository) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    const provider = { source: "phase21-postgres-test", searchJobs: vi.fn().mockImplementation((_params, context) =>
      new Promise((_, reject) => context.signal?.addEventListener("abort", () => reject(new Error("provider aborted")), { once: true }))) };
    const running = new JobSearchService(repository, provider, 20).process(search.id);
    await vi.waitFor(() => expect(provider.searchJobs).toHaveBeenCalledOnce());
    expect(await repository.cancelSearch(search.id, userId)).toBe("cancelled");
    expect((await running).jobs).toEqual([]);
    expect((await repository.findSearchById(search.id))?.processingStatus).toBe("CANCELLED");
    await new JobSearchService(repository, provider).process(search.id);
    expect(provider.searchJobs).toHaveBeenCalledOnce();
  });

  it("cancels only the current user's pending searches", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const first = await createSearch();
    const second = await createSearch();
    const other = await database.user.create({ data: { email: `cancel-other-${testRunId}@example.com`, name: "Other", passwordHash: "test-only" } });
    try {
      const theirs = await repository.createSearch(other.id, "Engineer", undefined, { page: 1, limit: 20 });
      expect(await repository.cancelPendingSearches(userId)).toBeGreaterThanOrEqual(2);
      expect((await repository.findSearchById(first.id))?.processingStatus).toBe("CANCELLED");
      expect((await repository.findSearchById(second.id))?.processingStatus).toBe("CANCELLED");
      expect((await repository.findSearchById(theirs.id))?.processingStatus).toBe("PENDING");
    } finally {
      await database.user.delete({ where: { id: other.id } });
    }
  });

  it("creates one fresh idempotent profile search after cancelling the old one", async () => {
    if (!repository) throw new Error("TEST_DATABASE_URL is required.");
    const now = new Date();
    const query = `Profile ${testRunId}`;
    const first = await repository.createProfileSearch(userId, query, "Raipur, India", { targetResults: 50 }, now);
    expect(await repository.cancelSearch(first.id, userId)).toBe("cancelled");
    const [second, concurrent] = await Promise.all([
      repository.createProfileSearch(userId, query, "Raipur, India", { targetResults: 50 }, now),
      repository.createProfileSearch(userId, query, "Raipur, India", { targetResults: 50 }, now),
    ]);
    expect(second.id).not.toBe(first.id);
    expect(concurrent.id).toBe(second.id);
    expect(second.processingStatus).toBe("PENDING");
  });

  it("reuses a manual search for the same account and request key", async () => {
    if (!repository) throw new Error("TEST_DATABASE_URL is required.");
    const key = randomUUID();
    const filters = { page: 1, limit: 20 };
    const [first, repeated] = await Promise.all([
      repository.createSearch(userId, "Backend Developer", "Raipur, India", filters, key),
      repository.createSearch(userId, "Backend Developer", "Raipur, India", filters, key),
    ]);
    expect(repeated.id).toBe(first.id);
    const fresh = await repository.createSearch(userId, "Backend Developer", "Raipur, India", filters, randomUUID());
    expect(fresh.id).not.toBe(first.id);
  });

  it("pages only owned recommendation inventory and retains a saved job after search deletion", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const owned = await createSearch();
    expect(await repository.claimSearch(owned.id, "recommendations-owner")).toBe(true);
    const ownedJobs = await repository.completeSearch(owned.id, "recommendations-owner", [sampleJob(`${testRunId}-owned-a`), sampleJob(`${testRunId}-owned-b`)]);
    if (!ownedJobs) throw new Error("Expected owned jobs.");
    const otherUser = await database.user.create({ data: { email: `recommendations-other-${testRunId}@example.test`, name: "Other", passwordHash: "test-only" } });
    try {
      const otherSearch = await repository.createSearch(otherUser.id, "Engineer", undefined, { page: 1, limit: 20 });
      expect(await repository.claimSearch(otherSearch.id, "other-owner")).toBe(true);
      const otherJobs = await repository.completeSearch(otherSearch.id, "other-owner", [sampleJob(`${testRunId}-other-only`)]);
      const first = await repository.listForRecommendationsBatch(userId, 1);
      const second = await repository.listForRecommendationsBatch(userId, 1, first[0]?.id);
      expect(new Set([...first, ...second].map((job) => job.id))).toEqual(new Set(ownedJobs.map((job) => job.id)));
      expect([...first, ...second].some((job) => job.id === otherJobs?.[0]?.id)).toBe(false);
      await database.savedJob.create({ data: { userId, jobId: ownedJobs[0].id } });
      await repository.deleteSearch(owned.id, userId);
      expect((await repository.listForRecommendationsBatch(userId, 10)).map((job) => job.id)).toContain(ownedJobs[0].id);
    } finally {
      await database.user.delete({ where: { id: otherUser.id } });
    }
  });

  it("allows only one concurrent claim and keeps completed membership and order on retry", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    const claims = await Promise.all([repository.claimSearch(search.id, "attempt-one"), repository.claimSearch(search.id, "attempt-two")]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const owner = claims[0] ? "attempt-one" : "attempt-two";
    const first = sampleJob(`${testRunId}-first`);
    const second = sampleJob(`${testRunId}-second`);
    await repository.completeSearch(search.id, owner, [first, second]);
    const before = await database.jobSearchResult.findMany({ where: { searchId: search.id }, orderBy: { position: "asc" } });
    expect(before.map((item) => item.position)).toEqual([0, 1]);

    const searchJobs = vi.fn().mockRejectedValue(new Error("Completed search called provider"));
    const service = new JobSearchService(repository, { source: "phase21-postgres-test", searchJobs });
    const retries = await Promise.all([service.process(search.id), service.process(search.id)]);
    expect(retries[0].jobs.map((job) => job.id)).toEqual(before.map((item) => item.jobId));
    expect(retries[1].jobs.map((job) => job.id)).toEqual(before.map((item) => item.jobId));
    expect(searchJobs).not.toHaveBeenCalled();
    expect(await repository.completeSearch(search.id, owner, [])).toBeNull();
    expect(await repository.markSearchFailedIfClaimed(search.id, owner, "LATE_FAILURE")).toBe(false);
    const after = await database.jobSearchResult.findMany({ where: { searchId: search.id }, orderBy: { position: "asc" } });
    expect(after).toEqual(before);
    expect((await repository.findSearchById(search.id))?.processingStatus).toBe("COMPLETED");
  });

  it("stores provider executions with completion and filters stable results by source", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    expect(await repository.claimSearch(search.id, "provider-owner")).toBe(true);
    const first = { ...sampleJob(`${testRunId}-source-first`), provenance: [
      { source: "phase21-postgres-test", externalId: `${testRunId}-source-first`, jobUrl: "https://example.com/first" },
      { source: "phase3-second-provider", externalId: `${testRunId}-alias`, jobUrl: "https://example.com/first" },
    ] };
    const second = { ...sampleJob(`${testRunId}-source-second`), source: "phase3-other-source" };
    const executions = [{ provider: "phase21-postgres-test", status: "COMPLETED" as const, resultCount: 1, durationMs: 10, attempts: 1, httpRequests: 1 }];
    await repository.completeSearch(search.id, "provider-owner", [first, second], executions);
    expect((await repository.findSearchById(search.id))?.providerExecutions).toEqual(executions);
    expect((await repository.findSearchResults(search.id, 1, 20, first.source)).jobs.map((job) => job.externalId)).toEqual([first.externalId]);
    expect((await repository.findSearchResults(search.id, 1, 20, "phase3-second-provider")).jobs.map((job) => job.externalId)).toEqual([first.externalId]);
    expect((await database.jobProvenance.findMany({ where: { jobId: (await repository.findSearchResults(search.id, 1, 20)).jobs[0].id } })).map((origin) => origin.source).sort()).toEqual(["phase21-postgres-test", "phase3-second-provider"]);
    expect((await repository.findSearchResults(search.id, 1, 20, second.source)).jobs.map((job) => job.externalId)).toEqual([second.externalId]);
    expect((await repository.findSearchResults(search.id, 1, 20)).jobs.map((job) => job.externalId)).toEqual([first.externalId, second.externalId]);
    expect(await repository.completeSearch(search.id, "provider-owner", [], [])).toBeNull();
    expect((await repository.findSearchById(search.id))?.providerExecutions).toEqual(executions);
    await database.job.deleteMany({ where: { externalId: second.externalId } });
  });

  it("publishes provider results incrementally without changing prior positions or accepting stale attempts", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    const attempt = "progressive-owner";
    expect(await repository.claimSearch(search.id, attempt)).toBe(true);
    const first = sampleJob(`${testRunId}-progressive-first`);
    const second = { ...sampleJob(`${testRunId}-progressive-second`), source: "phase3-second-provider" };
    const fast = { provider: first.source, status: "COMPLETED" as const, resultCount: 1, durationMs: 10, attempts: 1, httpRequests: 1 };
    const slow = { provider: "phase3-second-provider", status: "COMPLETED" as const, resultCount: 2, durationMs: 100, attempts: 1, httpRequests: 2 };

    expect(await repository.publishProviderOutcome(search.id, attempt, fast, [first])).toBe(1);
    expect((await repository.findSearchResults(search.id, 1, 20)).jobs.map((job) => job.externalId)).toEqual([first.externalId]);
    const before = await database.jobSearchResult.findMany({ where: { searchId: search.id }, orderBy: { position: "asc" } });
    const duplicate = { ...first, source: slow.provider, externalId: `${testRunId}-duplicate` };
    expect(await repository.publishProviderOutcome(search.id, attempt, slow, [duplicate, second])).toBe(1);
    const after = await database.jobSearchResult.findMany({ where: { searchId: search.id }, orderBy: { position: "asc" } });
    expect(after.map((item) => item.position)).toEqual([0, 1]);
    expect(after[0]).toEqual(before[0]);
    expect((await repository.findSearchResults(search.id, 1, 20, slow.provider)).jobs.map((job) => job.externalId)).toEqual([first.externalId, second.externalId]);
    expect(await repository.publishProviderOutcome(search.id, "stale-owner", slow, [sampleJob(`${testRunId}-stale`)])).toBeNull();
    expect(await repository.finishProgressiveSearch(search.id, "stale-owner", [])).toBe(false);
    expect(await repository.finishProgressiveSearch(search.id, attempt, [fast, slow])).toBe(true);
    expect(await repository.publishProviderOutcome(search.id, attempt, fast, [])).toBeNull();
    expect(await repository.markSearchFailedIfClaimed(search.id, attempt, "LATE_FAILURE")).toBe(false);
    expect(await database.jobSearchResult.findMany({ where: { searchId: search.id }, orderBy: { position: "asc" } })).toEqual(after);
  });

  it("keeps partial results and marks interrupted provider attempts for safe recovery", async () => {
    if (!repository) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    expect(await repository.claimSearch(search.id, "first-owner")).toBe(true);
    const first = sampleJob(`${testRunId}-recovery-first`);
    const completed = { provider: first.source, status: "COMPLETED" as const, resultCount: 1, durationMs: 5, attempts: 1, httpRequests: 1 };
    expect(await repository.publishProviderOutcome(search.id, "first-owner", completed, [first])).toBe(1);
    expect(await repository.recordProviderStarted(search.id, "first-owner", { provider: "apify-linkedin", status: "RUNNING", resultCount: 0, durationMs: 0, attempts: 0, httpRequests: 0, startedAt: new Date().toISOString() })).toBe(true);
    expect(await repository.releaseSearchClaim(search.id, "first-owner")).toBe(true);
    const released = await repository.findSearchById(search.id);
    expect(released?.processingStatus).toBe("PENDING");
    expect(released?.providerExecutions).toEqual(expect.arrayContaining([expect.objectContaining({ provider: "apify-linkedin", status: "FAILED", errorCode: "PROVIDER_INTERRUPTED" })]));
    expect((await repository.findSearchResults(search.id, 1, 20)).jobs.map((job) => job.externalId)).toEqual([first.externalId]);
    expect(await repository.claimSearch(search.id, "second-owner")).toBe(true);
    expect(await repository.publishProviderOutcome(search.id, "first-owner", completed, [])).toBeNull();
    expect(await repository.finishProgressiveSearch(search.id, "second-owner", [completed])).toBe(true);
  });

  it("adds provenance to a historical job without changing saved jobs or applications", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const legacy = sampleJob(`${testRunId}-legacy`);
    const { rawData: _rawData, provenance: _provenance, ...legacyFields } = legacy;
    const existing = await database.job.create({ data: legacyFields });
    await database.savedJob.create({ data: { userId, jobId: existing.id } });
    await database.application.create({ data: { userId, jobId: existing.id } });
    const search = await createSearch();
    expect(await repository.claimSearch(search.id, "legacy-owner")).toBe(true);
    const completed = await repository.completeSearch(search.id, "legacy-owner", [{ ...legacy, provenance: [
      { source: legacy.source, externalId: legacy.externalId, jobUrl: legacy.jobUrl },
      { source: "phase3-secondary", externalId: `${testRunId}-legacy-secondary`, jobUrl: legacy.jobUrl },
    ] }]);
    expect(completed?.[0].id).toBe(existing.id);
    expect(await database.savedJob.count({ where: { userId, jobId: existing.id } })).toBe(1);
    expect(await database.application.count({ where: { userId, jobId: existing.id } })).toBe(1);
    expect((await repository.findSearchResults(search.id, 1, 20, "phase3-secondary")).jobs.map((job) => job.id)).toEqual([existing.id]);
    expect(await database.job.count({ where: { source: legacy.source, externalId: legacy.externalId } })).toBe(1);
  });

  it("runs one provider request for concurrent workers sharing a search", async () => {
    if (!repository) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    let finishProvider: ((result: { jobs: Array<{ externalId: string; title: string; companyName: string; jobUrl: string }>; hasNextPage: false }) => void) | undefined;
    const searchJobs = vi.fn().mockImplementation(() => new Promise((resolve) => { finishProvider = resolve; }));
    const provider = { source: "phase21-postgres-test", searchJobs };
    const firstWorker = new JobSearchService(repository, provider).process(search.id);
    await vi.waitFor(() => expect(searchJobs).toHaveBeenCalledTimes(1));
    const secondWorker = new JobSearchService(repository, provider).process(search.id);
    finishProvider?.({ jobs: [{ externalId: `${testRunId}-concurrent`, title: "Concurrent", companyName: "Test Company", jobUrl: "https://example.com/concurrent" }], hasNextPage: false });
    const [firstResult, secondResult] = await Promise.all([firstWorker, secondWorker]);
    expect(searchJobs).toHaveBeenCalledTimes(1);
    expect(secondResult.jobs.map((job) => job.id)).toEqual(firstResult.jobs.map((job) => job.id));
    expect((await repository.findSearchResults(search.id, 1, 20)).total).toBe(1);
  });

  it("recovers an expired claim and rejects stale completion and late failure", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    const earlier = new Date(Date.now() - 181_000);
    expect(await repository.claimSearch(search.id, "interrupted", earlier)).toBe(true);
    expect(await repository.claimSearch(search.id, "recovery")).toBe(true);
    expect(await repository.completeSearch(search.id, "interrupted", [sampleJob(`${testRunId}-stale`)])).toBeNull();
    expect(await repository.markSearchFailedIfClaimed(search.id, "interrupted", "LATE_FAILURE")).toBe(false);
    const recovered = sampleJob(`${testRunId}-recovered`);
    await repository.completeSearch(search.id, "recovery", [recovered]);
    expect(await repository.markSearchFailedIfClaimed(search.id, "recovery", "LATE_FAILURE")).toBe(false);
    const results = await repository.findSearchResults(search.id, 1, 20);
    expect(results.jobs.map((job) => job.externalId)).toEqual([recovered.externalId]);
    expect(await database.job.count({ where: { externalId: `${testRunId}-stale` } })).toBe(0);
  });

  it("renews only the current processing attempt", async () => {
    if (!repository) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    const expired = new Date(Date.now() - 181_000);
    expect(await repository.claimSearch(search.id, "old-attempt", expired)).toBe(true);
    expect(await repository.claimSearch(search.id, "new-attempt")).toBe(true);
    expect(await repository.renewSearchClaim(search.id, "old-attempt")).toBe(false);
    expect(await repository.renewSearchClaim(search.id, "new-attempt")).toBe(true);
    expect((await repository.findSearchById(search.id))?.processingLeaseExpiresAt?.getTime()).toBeGreaterThan(Date.now() + 170_000);
  });

  it("renews a live worker lease before another worker can reclaim it", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    let finishProvider: ((value: { jobs: []; hasNextPage: false }) => void) | undefined;
    const searchJobs = vi.fn().mockImplementation(() => new Promise((resolve) => { finishProvider = resolve; }));
    const provider = { source: "phase21-postgres-test", searchJobs };
    const active = new JobSearchService(repository, provider, 25).process(search.id);
    await vi.waitFor(() => expect(searchJobs).toHaveBeenCalledOnce());
    await database.jobSearch.update({ where: { id: search.id }, data: { processingLeaseExpiresAt: new Date(Date.now() + 5) } });
    await vi.waitFor(async () => {
      const current = await repository.findSearchById(search.id);
      expect(current?.processingLeaseExpiresAt?.getTime()).toBeGreaterThan(Date.now() + 170_000);
    });
    const competing = new JobSearchService(repository, provider, 25).process(search.id);
    finishProvider?.({ jobs: [], hasNextPage: false });
    await Promise.all([active, competing]);
    expect(searchJobs).toHaveBeenCalledOnce();
    expect((await repository.findSearchById(search.id))?.processingStatus).toBe("COMPLETED");
  });

  it("aborts a provider after its search is deleted and rejects late results", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    let finishProvider: ((value: { jobs: Array<{ externalId: string; title: string; companyName: string; jobUrl: string }>; hasNextPage: false }) => void) | undefined;
    const aborted = vi.fn();
    const searchJobs = vi.fn().mockImplementation((_params, options: { signal: AbortSignal }) => new Promise((resolve) => {
      finishProvider = resolve;
      options.signal.addEventListener("abort", aborted, { once: true });
    }));
    const active = new JobSearchService(repository, { source: "phase21-postgres-test", searchJobs }, 25).process(search.id);
    await vi.waitFor(() => expect(searchJobs).toHaveBeenCalledOnce());
    expect(await repository.deleteSearch(search.id, userId)).toBe(true);
    await vi.waitFor(() => expect(aborted).toHaveBeenCalledOnce());
    finishProvider?.({ jobs: [{ externalId: `${testRunId}-late-deleted`, title: "Late", companyName: "Test Company", jobUrl: "https://example.com/late-deleted" }], hasNextPage: false });
    await expect(active).rejects.toThrow("claim was lost");
    expect(await database.job.count({ where: { externalId: `${testRunId}-late-deleted` } })).toBe(0);
  });

  it("does not let a stale worker overwrite a newer completed search", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    let finishOld: ((value: { jobs: Array<{ externalId: string; title: string; companyName: string; jobUrl: string }>; hasNextPage: false }) => void) | undefined;
    const oldProvider = { source: "phase21-postgres-test", searchJobs: vi.fn().mockImplementation(() => new Promise((resolve) => { finishOld = resolve; })) };
    const oldWorker = new JobSearchService(repository, oldProvider, 600_000).process(search.id);
    await vi.waitFor(() => expect(oldProvider.searchJobs).toHaveBeenCalledOnce());
    await database.jobSearch.update({ where: { id: search.id }, data: { processingLeaseExpiresAt: new Date(Date.now() - 1) } });
    const newerId = `${testRunId}-newer-result`;
    const newProvider = { source: "phase21-postgres-test", searchJobs: vi.fn().mockResolvedValue({ jobs: [{ externalId: newerId, title: "Newer", companyName: "Test Company", jobUrl: "https://example.com/newer" }], hasNextPage: false }) };
    await new JobSearchService(repository, newProvider, 25).process(search.id);
    const before = await database.jobSearchResult.findMany({ where: { searchId: search.id }, orderBy: { position: "asc" } });
    finishOld?.({ jobs: [{ externalId: `${testRunId}-stale-result`, title: "Stale", companyName: "Test Company", jobUrl: "https://example.com/stale" }], hasNextPage: false });
    await oldWorker;
    const after = await database.jobSearchResult.findMany({ where: { searchId: search.id }, orderBy: { position: "asc" } });
    expect(after).toEqual(before);
    expect((await repository.findSearchResults(search.id, 1, 20)).jobs.map((job) => job.externalId)).toEqual([newerId]);
    expect(await database.job.count({ where: { externalId: `${testRunId}-stale-result` } })).toBe(0);
  });

  it("enforces search ownership and paginates only that search's results over HTTP", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    const otherUser = await database.user.create({ data: { email: `phase21-other-${testRunId}@example.com`, name: "Other User", passwordHash: "test-only" } });
    const otherSearch = await repository.createSearch(otherUser.id, "Engineer", undefined, { page: 1, limit: 20 });
    expect(await repository.claimSearch(search.id, "http-owner")).toBe(true);
    expect(await repository.claimSearch(otherSearch.id, "http-other")).toBe(true);
    await repository.completeSearch(search.id, "http-owner", [sampleJob(`${testRunId}-page-one`), sampleJob(`${testRunId}-page-two`)]);
    await repository.completeSearch(otherSearch.id, "http-other", [sampleJob(`${testRunId}-other-user`)]);

    const { app } = await import("../app.js");
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Expected a TCP server address.");
      const baseUrl = `http://127.0.0.1:${address.port}/api/v1/searches/${search.id}`;
      const auth = new AuthService(new UserRepository(database));
      const owner = await database.user.findUniqueOrThrow({ where: { id: userId } });
      const ownerCookie = `${AUTH_COOKIE_NAME}=${auth.createSessionToken(owner)}`;
      const otherCookie = `${AUTH_COOKIE_NAME}=${auth.createSessionToken(otherUser)}`;
      const firstResponse = await fetch(`${baseUrl}/results?page=1&limit=1`, { headers: { Cookie: ownerCookie } });
      const secondResponse = await fetch(`${baseUrl}/results?page=2&limit=1`, { headers: { Cookie: ownerCookie } });
      const resultSchema = z.object({ data: z.object({ jobs: z.array(z.object({ id: z.string() })), pagination: z.object({ total: z.number(), page: z.number(), hasNextPage: z.boolean() }) }) });
      const firstPage = resultSchema.parse(await firstResponse.json()).data;
      const secondPage = resultSchema.parse(await secondResponse.json()).data;
      expect([firstResponse.status, secondResponse.status]).toEqual([200, 200]);
      expect(firstPage.pagination).toMatchObject({ page: 1, total: 2, hasNextPage: true });
      expect(secondPage.pagination).toMatchObject({ page: 2, total: 2, hasNextPage: false });
      expect(firstPage.jobs).toHaveLength(1);
      expect(secondPage.jobs).toHaveLength(1);
      expect(firstPage.jobs[0].id).not.toBe(secondPage.jobs[0].id);
      expect((await fetch(`${baseUrl}/results`, { headers: { Cookie: otherCookie } })).status).toBe(404);
      expect((await fetch(`${baseUrl}/status`, { headers: { Cookie: otherCookie } })).status).toBe(404);
      expect((await fetch(`${baseUrl}/results`)).status).toBe(401);
      const pending = await createSearch();
      const cancelUrl = `http://127.0.0.1:${address.port}/api/v1/searches/${pending.id}/cancel`;
      expect((await fetch(cancelUrl, { method: "POST", headers: { Cookie: otherCookie } })).status).toBe(404);
      expect((await fetch(cancelUrl, { method: "POST", headers: { Cookie: ownerCookie } })).status).toBe(200);
      expect((await repository.findSearchById(pending.id))?.processingStatus).toBe("CANCELLED");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await database.user.delete({ where: { id: otherUser.id } });
    }
  });

  it("leaves shared jobs, saved jobs, and applications after deleting an active search", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    const otherSearch = await createSearch();
    const shared = sampleJob(`${testRunId}-shared`);
    expect(await repository.claimSearch(search.id, "active")).toBe(true);
    expect(await repository.claimSearch(otherSearch.id, "other")).toBe(true);
    const completed = await repository.completeSearch(otherSearch.id, "other", [shared]);
    const job = completed?.[0];
    if (!job) throw new Error("Expected the shared job to be persisted.");
    await database.savedJob.create({ data: { userId, jobId: job.id } });
    await database.application.create({ data: { userId, jobId: job.id } });
    expect(await repository.deleteSearch(search.id, userId)).toBe(true);
    expect(await repository.completeSearch(search.id, "active", [sampleJob(`${testRunId}-deleted`)])).toBeNull();
    expect(await repository.markSearchFailedIfClaimed(search.id, "active", "LATE_FAILURE")).toBe(false);
    expect(await database.job.findUnique({ where: { id: job.id } })).not.toBeNull();
    expect(await database.savedJob.count({ where: { userId, jobId: job.id } })).toBe(1);
    expect(await database.application.count({ where: { userId, jobId: job.id } })).toBe(1);
    expect((await repository.findSearchResults(otherSearch.id, 1, 20)).jobs.map((item) => item.id)).toEqual([job.id]);
  });

  it("does not persist provider results after the search is deleted mid-process", async () => {
    if (!repository || !database) throw new Error("TEST_DATABASE_URL is required.");
    const search = await createSearch();
    let finishProvider: ((result: { jobs: Array<{ externalId: string; title: string; companyName: string; jobUrl: string }>; hasNextPage: false }) => void) | undefined;
    const provider = { source: "phase21-postgres-test", searchJobs: vi.fn().mockImplementation(() => new Promise((resolve) => { finishProvider = resolve; })) };
    const processing = new JobSearchService(repository, provider).process(search.id);
    await vi.waitFor(() => expect(provider.searchJobs).toHaveBeenCalledTimes(1));
    expect(await repository.deleteSearch(search.id, userId)).toBe(true);
    finishProvider?.({ jobs: [{ externalId: `${testRunId}-deleted-mid-process`, title: "Deleted", companyName: "Test Company", jobUrl: "https://example.com/deleted" }], hasNextPage: false });
    await expect(processing).rejects.toMatchObject({ code: "SEARCH_NOT_FOUND" });
    expect(await database.job.count({ where: { externalId: `${testRunId}-deleted-mid-process` } })).toBe(0);
  });
});


vi.mock("../services/discovery-control.js", () => ({ requireDiscoveryEnabled: async () => undefined, isDiscoveryEnabled: async () => true }));
