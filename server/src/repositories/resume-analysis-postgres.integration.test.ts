import { isolatedTestDatabase } from "../test-support/isolated-databases.js";
import { afterAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { candidateProfileSchema } from "../types/profile.js";
import { ResumeRepository } from "./resume-repository.js";
import { JobRepository } from "./job-repository.js";
import { ResumeDiscoveryService } from "../services/resume-discovery-service.js";
import { extractResumeFacts } from "../services/resume-facts.js";

const testDatabaseUrl = isolatedTestDatabase();
const database = testDatabaseUrl ? new PrismaClient({ datasources: { db: { url: testDatabaseUrl } } }) : null;
const suite = database ? describe : describe.skip;

afterAll(async () => { await database?.$disconnect(); });

suite("isolated PostgreSQL resume analysis", () => {
  it("preserves user preferences on extraction and enforces analysis ownership", async () => {
    if (!database) throw new Error("TEST_DATABASE_URL is required.");
    const repository = new ResumeRepository(database);
    const user = await database.user.create({ data: { email: `analysis-${crypto.randomUUID()}@example.test`, name: "Analysis Test", passwordHash: "test-only" } });
    const other = await database.user.create({ data: { email: `analysis-${crypto.randomUUID()}@example.test`, name: "Other Test", passwordHash: "test-only" } });
    try {
      const resume = await repository.create(user.id, { originalFileName: "test.pdf", mimeType: "application/pdf", fileSize: 100, storageKey: `${crypto.randomUUID()}.pdf`, extractedText: "Engineer" });
      const first = candidateProfileSchema.parse({ headline: "Engineer", preferences: { targetRoles: ["Backend Engineer"], locations: ["Raipur"] } });
      await repository.saveParsedAnalysis(user.id, resume.id, "deterministic", first, extractResumeFacts(first));
      await repository.saveProfile(user.id, { ...first, headline: "My chosen headline", skills: ["React"] });
      const extracted = candidateProfileSchema.parse({ headline: "Senior Engineer", summary: "New extracted summary", skills: ["TypeScript"] });
      await repository.saveParsedAnalysis(user.id, resume.id, "deterministic", extracted, extractResumeFacts(extracted));
      const saved = await repository.getProfile(user.id);
      expect(saved?.headline).toBe("My chosen headline");
      expect(saved?.summary).toBe("New extracted summary");
      expect(candidateProfileSchema.parse(saved).skills).toEqual(["React"]);
      expect(candidateProfileSchema.parse(saved).preferences.targetRoles).toEqual(["Backend Engineer"]);
      expect((await repository.getAnalysis(user.id, resume.id))?.source).toBe("deterministic");
      await expect(repository.saveParsedAnalysis(user.id, "missing-resume", "gemini", first, extractResumeFacts(first))).rejects.toThrow();
      expect(candidateProfileSchema.parse(await repository.getProfile(user.id)).headline).toBe("My chosen headline");
      await repository.markCompleted(resume.id);
      expect(await repository.getActiveResumeId(user.id)).toBe(resume.id);
      expect(await repository.getAnalysis(other.id, resume.id)).toBeNull();
      await repository.deleteForUser(resume.id, user.id);
      expect(await repository.getAnalysis(user.id, resume.id)).toBeNull();
      expect((await repository.getProfile(user.id))?.headline).toBe("My chosen headline");
    } finally {
      await database.user.deleteMany({ where: { id: { in: [user.id, other.id] } } });
    }
  });

  it("uses the last successful extraction as the correction baseline after a later fallback", async () => {
    if (!database) throw new Error("TEST_DATABASE_URL is required.");
    const repository = new ResumeRepository(database);
    const user = await database.user.create({ data: { email: `baseline-${crypto.randomUUID()}@example.test`, name: "Baseline Test", passwordHash: "test-only" } });
    try {
      const firstResume = await repository.create(user.id, { originalFileName: "first.pdf", mimeType: "application/pdf", fileSize: 100, storageKey: `${crypto.randomUUID()}.pdf`, extractedText: "Engineer" });
      const first = candidateProfileSchema.parse({ headline: "Engineer", location: "Bengaluru", skills: ["Node.js"] });
      await repository.saveParsedAnalysis(user.id, firstResume.id, "gemini", first, extractResumeFacts(first));
      await repository.markCompleted(firstResume.id);
      await repository.saveProfile(user.id, { ...first, location: "Raipur" });

      const fallbackResume = await repository.create(user.id, { originalFileName: "fallback.pdf", mimeType: "application/pdf", fileSize: 100, storageKey: `${crypto.randomUUID()}.pdf`, extractedText: "Engineer" });
      const fallback = candidateProfileSchema.parse({ headline: "Engineer", location: "Bengaluru", skills: ["SQL"] });
      await repository.saveAnalysis(user.id, fallbackResume.id, "deterministic", fallback, extractResumeFacts(fallback));
      await repository.markCompleted(fallbackResume.id);
      expect(await repository.getActiveResumeId(user.id)).toBe(firstResume.id);

      const improved = candidateProfileSchema.parse({ headline: "Engineer", location: "Bengaluru", skills: ["Node.js", "PostgreSQL"] });
      await repository.saveParsedAnalysis(user.id, firstResume.id, "gemini", improved, extractResumeFacts(improved));
      const saved = candidateProfileSchema.parse(await repository.getProfile(user.id));
      expect(saved.location).toBe("Raipur");
      expect(saved.skills).toEqual(["Node.js", "PostgreSQL"]);
    } finally {
      await database.user.delete({ where: { id: user.id } });
    }
  });

  it("creates one automatic search per resume and queues the same search on retry", async () => {
    if (!database) throw new Error("TEST_DATABASE_URL is required.");
    const resumes = new ResumeRepository(database);
    const user = await database.user.create({ data: { email: `discovery-${crypto.randomUUID()}@example.test`, name: "Discovery Test", passwordHash: "test-only" } });
    const queued: string[] = [];
    try {
      const resume = await resumes.create(user.id, { originalFileName: "test.pdf", mimeType: "application/pdf", fileSize: 100, storageKey: `${crypto.randomUUID()}.pdf`, extractedText: "Engineer" });
      await resumes.saveProfile(user.id, candidateProfileSchema.parse({ headline: "Engineer", preferences: { targetRoles: ["Backend Engineer"], locations: ["Raipur, India"] } }));
      const discovery = new ResumeDiscoveryService(new JobRepository(database), resumes, async ({ searchId }) => { queued.push(searchId); }, () => true);
      const first = await discovery.startForResume(user.id, resume.id);
      const second = await discovery.startForResume(user.id, resume.id);
      if (!first) throw new Error("Expected an automatic search.");
      expect(first?.id).toBe(second?.id);
      expect(queued).toEqual([first?.id, first?.id]);
      expect(await database.jobSearch.count({ where: { sourceResumeId: resume.id } })).toBe(1);
      expect((await new JobRepository(database).listPendingSearches()).some((item) => item.id === first.id)).toBe(true);
      await database.jobSearch.update({ where: { id: first.id }, data: { processingStatus: "COMPLETED" } });
      expect((await new JobRepository(database).listPendingSearches()).some((item) => item.id === first.id)).toBe(false);
    } finally {
      await database.user.delete({ where: { id: user.id } });
    }
  });

  it("reuses a completed profile search even when it found zero jobs", async () => {
    if (!database) throw new Error("TEST_DATABASE_URL is required.");
    const user = await database.user.create({ data: { email: `profile-search-${crypto.randomUUID()}@example.test`, name: "Profile Search Test", passwordHash: "test-only" } });
    const jobs = new JobRepository(database);
    try {
      const filters = { page: 1, limit: 20, targetResults: 50 };
      const when = new Date("2026-12-07T10:00:00Z");
      const first = await jobs.createProfileSearch(user.id, "DevOps Engineer", "Raipur, India", filters, when);
      expect((await jobs.listPendingSearches()).some((item) => item.id === first.id)).toBe(true);
      await database.jobSearch.update({ where: { id: first.id }, data: { processingStatus: "COMPLETED" } });
      const repeated = await jobs.createProfileSearch(user.id, "DevOps Engineer", "Raipur, India", filters, when);
      expect(repeated.id).toBe(first.id);
      expect(repeated.processingStatus).toBe("COMPLETED");
      expect(await database.jobSearchResult.count({ where: { searchId: first.id } })).toBe(0);
      expect((await jobs.listPendingSearches()).some((item) => item.id === first.id)).toBe(false);
    } finally {
      await database.user.delete({ where: { id: user.id } });
    }
  });
});


vi.mock("../services/discovery-control.js", () => ({ requireDiscoveryEnabled: async () => undefined, isDiscoveryEnabled: async () => true }));
