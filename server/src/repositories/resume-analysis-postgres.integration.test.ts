import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { candidateProfileSchema } from "../types/profile.js";
import { ResumeRepository } from "./resume-repository.js";
import { JobRepository } from "./job-repository.js";
import { ResumeDiscoveryService } from "../services/resume-discovery-service.js";
import { extractResumeFacts } from "../services/resume-facts.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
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
      await repository.saveExtractedProfile(user.id, first);
      await repository.saveAnalysis(user.id, resume.id, "deterministic", first, extractResumeFacts(first));
      await repository.saveProfile(user.id, { ...first, headline: "My chosen headline", skills: ["React"] });
      const extracted = candidateProfileSchema.parse({ headline: "Senior Engineer", summary: "New extracted summary", skills: ["TypeScript"] });
      await repository.saveExtractedProfile(user.id, extracted);
      await repository.saveAnalysis(user.id, resume.id, "deterministic", extracted, extractResumeFacts(extracted));
      const saved = await repository.getProfile(user.id);
      expect(saved?.headline).toBe("My chosen headline");
      expect(saved?.summary).toBe("New extracted summary");
      expect(candidateProfileSchema.parse(saved).skills).toEqual(["React"]);
      expect(candidateProfileSchema.parse(saved).preferences.targetRoles).toEqual(["Backend Engineer"]);
      expect((await repository.getAnalysis(user.id, resume.id))?.source).toBe("deterministic");
      expect(await repository.getAnalysis(other.id, resume.id)).toBeNull();
      await repository.deleteForUser(resume.id, user.id);
      expect(await repository.getAnalysis(user.id, resume.id)).toBeNull();
      expect((await repository.getProfile(user.id))?.headline).toBe("My chosen headline");
    } finally {
      await database.user.deleteMany({ where: { id: { in: [user.id, other.id] } } });
    }
  });

  it("creates one automatic search per resume and queues the same search on retry", async () => {
    if (!database) throw new Error("TEST_DATABASE_URL is required.");
    const resumes = new ResumeRepository(database);
    const user = await database.user.create({ data: { email: `discovery-${crypto.randomUUID()}@example.test`, name: "Discovery Test", passwordHash: "test-only" } });
    const queued: string[] = [];
    try {
      const resume = await resumes.create(user.id, { originalFileName: "test.pdf", mimeType: "application/pdf", fileSize: 100, storageKey: `${crypto.randomUUID()}.pdf`, extractedText: "Engineer" });
      await resumes.saveProfile(user.id, candidateProfileSchema.parse({ headline: "Engineer", preferences: { targetRoles: ["Backend Engineer"] } }));
      const discovery = new ResumeDiscoveryService(new JobRepository(database), resumes, async ({ searchId }) => { queued.push(searchId); }, () => true);
      const first = await discovery.startForResume(user.id, resume.id);
      const second = await discovery.startForResume(user.id, resume.id);
      if (!first) throw new Error("Expected an automatic search.");
      expect(first?.id).toBe(second?.id);
      expect(queued).toEqual([first?.id, first?.id]);
      expect(await database.jobSearch.count({ where: { sourceResumeId: resume.id } })).toBe(1);
      expect((await new JobRepository(database).listPendingResumeSearches()).some((item) => item.id === first.id)).toBe(true);
      await database.jobSearch.update({ where: { id: first.id }, data: { processingStatus: "COMPLETED" } });
      expect((await new JobRepository(database).listPendingResumeSearches()).some((item) => item.id === first.id)).toBe(false);
    } finally {
      await database.user.delete({ where: { id: user.id } });
    }
  });
});
