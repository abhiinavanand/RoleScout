import { isolatedTestDatabase } from "../test-support/isolated-databases.js";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { EmailApplicationRepository } from "./email-application-repository.js";

const databaseUrl = isolatedTestDatabase();
const database = databaseUrl ? new PrismaClient({ datasources: { db: { url: databaseUrl } } }) : null;

(database ? describe : describe.skip)("email application database claims", () => {
  beforeAll(async () => { await database!.$connect(); });
  afterAll(async () => { await database!.$disconnect(); });

  it("allows one concurrent sender and atomically records Gmail ID with application status", async () => {
    const suffix = randomUUID();
    const user = await database!.user.create({ data: { name: "Test User", email: `phase7a-${suffix}@example.test`, passwordHash: "test-only" } });
    const job = await database!.job.create({ data: { source: "test", externalId: suffix, title: "Engineer", companyName: "Example", jobUrl: "https://example.test/jobs/1", description: "Test role" } });
    try {
      await database!.verifiedApplicationEmail.create({ data: { jobId: job.id, email: "jobs@example.test", evidenceUrl: "https://example.test/jobs/1", verifiedAt: new Date(), verifiedBy: "test" } });
      const draft = await database!.emailApplicationDraft.create({ data: { userId: user.id, jobId: job.id, recipientEmail: "jobs@example.test", subject: "Application", emailBody: "Hello", coverLetter: "Dear team" } });
      const repository = new EmailApplicationRepository(database!);
      const [first, second] = await Promise.all([repository.claimSend(user.id, draft.id, "attempt-1"), repository.claimSend(user.id, draft.id, "attempt-2")]);
      expect([first, second].filter(Boolean)).toHaveLength(1);
      const winner = first ? "attempt-1" : "attempt-2";
      const sent = await repository.finishSend(user.id, draft.id, winner, "gmail-message-test");
      expect(sent?.status).toBe("SENT");
      expect(sent?.gmailMessageId).toBe("gmail-message-test");
      expect(await repository.claimSend(user.id, draft.id, "attempt-3")).toBe(false);
      const application = await database!.application.findUnique({ where: { userId_jobId: { userId: user.id, jobId: job.id } } });
      expect(application?.status).toBe("APPLIED");
      expect(application?.appliedAt).toBeTruthy();
    } finally {
      await database!.user.delete({ where: { id: user.id } });
      await database!.job.delete({ where: { id: job.id } });
    }
  });
});
