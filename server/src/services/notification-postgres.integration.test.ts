import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const isolated = Boolean(process.env.TEST_DATABASE_URL && process.env.TEST_DATABASE_URL === process.env.DATABASE_URL
  && new URL(process.env.TEST_DATABASE_URL).pathname.startsWith("/rolescout_verify_"));

describe.runIf(isolated)("notifications on isolated PostgreSQL", () => {
  let db: typeof import("../config/database.js").prisma;
  let service: import("./notification-service.js").NotificationService;
  const users: string[] = [];
  const jobs: string[] = [];
  beforeAll(async () => {
    db = (await import("../config/database.js")).prisma;
    service = new (await import("./notification-service.js")).NotificationService();
    for (let index = 0; index < 2; index++) {
      const user = await db.user.create({ data: { email: randomUUID() + "@example.test", name: "Notification test",
        passwordHash: "test", createdAt: new Date(Date.now() - 86_400_000) } });
      users.push(user.id);
      await db.candidateProfile.create({ data: { userId: user.id, headline: "Backend Developer",
        skills: ["Node.js"], education: [], experience: [], projects: [], certifications: [], links: [], preferences: {} } });
      await service.preferences(user.id);
      await service.savePreferences(user.id, { newJobs: true, minScore: 0, searchUpdates: true,
        applicationReminders: true, resumeUpdates: true, digestFrequency: "weekly" });
    }
    const job = await db.job.create({ data: { externalId: randomUUID(), source: "test", title: "Backend Developer",
      companyName: "Example", jobUrl: "https://example.test/job", description: "Node.js development" } });
    jobs.push(job.id);
  });
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.job.deleteMany({ where: { id: { in: jobs } } });
    await db.$disconnect();
  });

  it("deduplicates concurrent reconciliation and persists grouped alerts across service instances", async () => {
    const search = await db.jobSearch.create({ data: { userId: users[0], query: "Backend Developer", filters: {},
      processingStatus: "COMPLETED", processingCompletedAt: new Date(), results: { create: { jobId: jobs[0], position: 0 } } } });
    await db.discoveryRun.create({ data: { id: randomUUID(), userId: users[0], state: "queued",
      startedAt: new Date(Date.now() - 1000), searchIds: [search.id] } });
    await db.application.create({ data: { userId: users[0], jobId: jobs[0], status: "APPLIED",
      appliedAt: new Date(Date.now() - 8 * 86_400_000) } });
    const OtherService = (await import("./notification-service.js")).NotificationService;
    await Promise.all([service.reconcileUser(users[0]), new OtherService().reconcileUser(users[0])]);
    const page = await new OtherService().list(users[0]);
    expect(page.items.map((item) => item.category).sort()).toEqual(["APPLICATION_REMINDER", "DISCOVERY_COMPLETE", "NEW_JOBS"]);
    expect(page.unread).toBe(3);
    expect((await service.list(users[1])).total).toBe(0);
    const digest = await service.digest(users[0], "weekly");
    expect(digest.deliveryEnabled).toBe(false);
    expect(digest.matches.map((item) => item.id)).toContain(jobs[0]);
    await service.reconcileUser(users[0]);
    expect((await service.list(users[0])).total).toBe(3);
  });

  it("enforces ownership, read and dismissal state", async () => {
    const notification = (await service.list(users[0])).items[0];
    expect(await service.update(users[1], notification.id, true)).toEqual({ updated: 0 });
    expect(await service.update(users[1], null, false)).toEqual({ updated: 0 });
    await service.update(users[0], notification.id, false);
    expect((await service.list(users[0])).unread).toBe(2);
    await service.update(users[0], null, false);
    expect((await service.list(users[0])).unread).toBe(0);
    await service.update(users[0], notification.id, true);
    await service.reconcileUser(users[0]);
    expect((await service.list(users[0])).total).toBe(2);
  });

  it("respects opt-outs and reports partial failures once", async () => {
    await service.savePreferences(users[1], { newJobs: false, minScore: 90, searchUpdates: false,
      applicationReminders: false, resumeUpdates: false, digestFrequency: "off" });
    await db.jobSearch.create({ data: { userId: users[1], query: "Failed", filters: {},
      processingStatus: "FAILED", processingFailedAt: new Date() } });
    await service.reconcileUser(users[1]);
    expect((await service.list(users[1])).total).toBe(0);
    await service.savePreferences(users[1], { newJobs: false, minScore: 90, searchUpdates: true,
      applicationReminders: false, resumeUpdates: false, digestFrequency: "off" });
    await service.reconcileUser(users[1]);
    expect((await service.list(users[1])).items[0].category).toBe("DISCOVERY_FAILURE");
  });

  it("groups scheduled partial failures and records resume completion", async () => {
    const search = await db.jobSearch.create({ data: { userId: users[1], query: "Platform Engineer", filters: {},
      processingStatus: "COMPLETED", processingCompletedAt: new Date(), providerExecutions: [{ provider: "test",
        status: "FAILED", resultCount: 0, durationMs: 10, attempts: 1, httpRequests: 0 }] } });
    const run = await db.discoveryRun.create({ data: { id: randomUUID(), userId: users[1], state: "queued", searchIds: [search.id] } });
    const resume = await db.resume.create({ data: { userId: users[1], originalFileName: "test.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", fileSize: 1,
      storageKey: randomUUID(), extractedText: "Synthetic test", processingStatus: "COMPLETED", processingCompletedAt: new Date() } });
    await service.savePreferences(users[1], { newJobs: false, minScore: 90, searchUpdates: true,
      applicationReminders: false, resumeUpdates: true, digestFrequency: "off" });
    await service.reconcileUser(users[1]);
    const notices = (await service.list(users[1])).items;
    expect(notices.find((item) => item.eventKey === `scheduled:${run.id}`)?.category).toBe("DISCOVERY_FAILURE");
    expect(notices.some((item) => item.eventKey === `search-failure:${search.id}`)).toBe(false);
    expect(notices.some((item) => item.eventKey.startsWith(`resume:${resume.id}:`))).toBe(true);
  });
});
