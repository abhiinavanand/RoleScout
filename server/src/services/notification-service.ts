import { z } from "zod";
import { prisma } from "../config/database.js";
import { candidateProfileSchema } from "../types/profile.js";
import { calculateMatch } from "../modules/matching/matching.engine.js";
import { parseProviderExecutions } from "../types/jobs.js";

export const notificationPreferencesSchema = z.object({
  newJobs: z.boolean(), minScore: z.number().int().min(0).max(100),
  searchUpdates: z.boolean(), applicationReminders: z.boolean(), resumeUpdates: z.boolean(),
  digestFrequency: z.enum(["off", "daily", "weekly"]),
});
type Preferences = z.infer<typeof notificationPreferencesSchema>;
type Notice = { eventKey: string; category: string; title: string; body: string; destination: string };

export class NotificationService {
  async preferences(userId: string) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true } });
    await prisma.notificationPreference.createMany({ data: [{ userId, createdAt: user.createdAt }], skipDuplicates: true });
    return prisma.notificationPreference.findUniqueOrThrow({ where: { userId } });
  }

  async savePreferences(userId: string, input: Preferences) {
    await this.preferences(userId);
    return prisma.notificationPreference.update({ where: { userId }, data: {
      ...notificationPreferencesSchema.parse(input), revision: { increment: 1 },
    } });
  }

  async list(userId: string, page = 1) {
    const where = { userId, dismissedAt: null };
    const [items, total, unread] = await Promise.all([
      prisma.notification.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 20, take: 20 }),
      prisma.notification.count({ where }), prisma.notification.count({ where: { ...where, readAt: null } }),
    ]);
    return { items, total, unread, page, totalPages: Math.ceil(total / 20) };
  }

  async update(userId: string, id: string | null, dismiss: boolean) {
    const now = new Date();
    const result = await prisma.notification.updateMany({
      where: { userId, dismissedAt: null, ...(id ? { id } : {}), ...(dismiss ? {} : { readAt: null }) },
      data: dismiss ? { dismissedAt: now, readAt: now } : { readAt: now },
    });
    return { updated: result.count };
  }

  async digest(userId: string, frequency: "daily" | "weekly") {
    const since = new Date(Date.now() - (frequency === "daily" ? 1 : 7) * 86_400_000);
    const [items, profile, jobs, preferences] = await Promise.all([prisma.notification.findMany({
      where: { userId, createdAt: { gte: since }, category: { in: ["NEW_JOBS", "DISCOVERY_COMPLETE", "DISCOVERY_FAILURE", "APPLICATION_REMINDER", "RESUME"] } },
      orderBy: { createdAt: "desc" }, take: 100,
    }), prisma.candidateProfile.findUnique({ where: { userId } }),
    prisma.job.findMany({ where: { searchResults: { some: { search: { userId, processingCompletedAt: { gte: since } } },
      none: { search: { userId, processingCompletedAt: { lt: since } } } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 500 }),
    this.preferences(userId)]);
    const candidate = profile ? candidateProfileSchema.safeParse(profile) : null;
    const matches = candidate?.success ? jobs.map((job) => ({ id: job.id, title: job.title, company: job.companyName,
      score: calculateMatch(candidate.data, job).score })).filter((job) => job.score >= preferences.minScore)
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, 20) : [];
    return { frequency, since, items, matches, deliveryEnabled: false };
  }

  private async publish(userId: string, notices: Notice[], revision: number) {
    if (!notices.length) return;
    await prisma.$transaction(async (transaction) => {
      // Lock the preference row so an opt-out cannot race with publication.
      const current = await transaction.notificationPreference.updateMany({
        where: { userId, revision }, data: { revision: { increment: 0 } },
      });
      if (!current.count) return;
      await transaction.notification.createMany({
        data: notices.map((notice) => ({ userId, ...notice })), skipDuplicates: true,
      });
    });
  }

  async reconcileUser(userId: string, now = new Date()) {
    const pref = await this.preferences(userId);
    const notices: Notice[] = [];
    const since = new Date(Math.max(pref.createdAt.getTime(), now.getTime() - 30 * 86_400_000));
    if (pref.searchUpdates || pref.newJobs) {
      const runs = pref.searchUpdates ? await prisma.discoveryRun.findMany({ where: {
        userId, startedAt: { gte: since }, state: { in: ["queued", "failed", "interrupted"] },
      } }) : [];
      const scheduledSearches = new Set(runs.flatMap((run) => run.searchIds));
      const profile = pref.newJobs ? await prisma.candidateProfile.findUnique({ where: { userId } }) : null;
      const candidate = profile ? candidateProfileSchema.safeParse(profile) : null;
      let cursor: string | undefined;
      do {
        const searches = await prisma.jobSearch.findMany({
          where: { userId, OR: [{ processingCompletedAt: { gte: since } }, { processingFailedAt: { gte: since } }],
            processingStatus: { in: ["COMPLETED", "FAILED"] } },
          select: { id: true, query: true, processingStatus: true, providerExecutions: true },
          orderBy: { id: "asc" }, take: 100, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        for (const search of searches) {
          const executions = parseProviderExecutions(search.providerExecutions);
          if (pref.searchUpdates && !scheduledSearches.has(search.id) && (search.processingStatus === "FAILED" || executions.some((item) => item.status === "FAILED"))) notices.push({
            eventKey: "search-failure:" + search.id, category: "DISCOVERY_FAILURE", title: "Discovery needs attention",
            body: search.processingStatus === "FAILED" ? `Search for ${search.query} failed.` : `Some sources failed for ${search.query}.`,
            destination: "/jobs?searchId=" + encodeURIComponent(search.id),
          });
          if (!pref.newJobs || !candidate?.success || search.processingStatus !== "COMPLETED") continue;
          // Claim each newly discovered job once, even when searches finish concurrently.
          let resultCursor: string | undefined;
          do {
            const results = await prisma.jobSearchResult.findMany({
              where: { searchId: search.id, job: { searchResults: { none: { search: { userId, createdAt: { lt: pref.createdAt } } } } } },
              select: { jobId: true }, orderBy: { jobId: "asc" }, take: 100,
              ...(resultCursor ? { cursor: { searchId_jobId: { searchId: search.id, jobId: resultCursor } }, skip: 1 } : {}),
            });
            if (results.length) await prisma.notificationJobDiscovery.createMany({
              data: results.map((result) => ({ userId, jobId: result.jobId, searchId: search.id })), skipDuplicates: true,
            });
            resultCursor = results.length === 100 ? results.at(-1)?.jobId : undefined;
          } while (resultCursor);
          let matchCursor: string | undefined;
          let matchCount = 0;
          do {
            const jobs = await prisma.notificationJobDiscovery.findMany({
              where: { userId, searchId: search.id }, orderBy: { jobId: "asc" }, take: 100,
              ...(matchCursor ? { cursor: { userId_jobId: { userId, jobId: matchCursor } }, skip: 1 } : {}),
            });
            const records = await prisma.job.findMany({ where: { id: { in: jobs.map((job) => job.jobId) } } });
            matchCount += records.filter((job) => calculateMatch(candidate.data, job).score >= pref.minScore).length;
            matchCursor = jobs.length === 100 ? jobs.at(-1)?.jobId : undefined;
          } while (matchCursor);
          if (matchCount) notices.push({ eventKey: "matches:" + search.id, category: "NEW_JOBS", title: "New matching opportunities",
            body: `${matchCount} jobs for ${search.query} meet your ${pref.minScore}% threshold.`, destination: "/recommendations" });
        }
        cursor = searches.length === 100 ? searches.at(-1)?.id : undefined;
      } while (cursor);
      if (pref.searchUpdates) {
        for (const run of runs) {
          const pending = await prisma.jobSearch.count({ where: { userId, id: { in: run.searchIds }, processingStatus: { in: ["PENDING", "PROCESSING"] } } });
          if (pending) continue;
          const count = await prisma.job.count({ where: { searchResults: {
            some: { searchId: { in: run.searchIds } },
            none: { search: { userId, createdAt: { lt: run.startedAt } } },
          } } });
          const searches = await prisma.jobSearch.findMany({ where: { userId, id: { in: run.searchIds } },
            select: { processingStatus: true, providerExecutions: true } });
          const failed = run.state !== "queued" || searches.some((search) => search.processingStatus === "FAILED"
            || parseProviderExecutions(search.providerExecutions).some((execution) => execution.status === "FAILED"));
          notices.push({ eventKey: "scheduled:" + run.id, category: failed ? "DISCOVERY_FAILURE" : "DISCOVERY_COMPLETE",
            title: failed ? "Scheduled discovery needs attention" : "Scheduled discovery finished",
            body: `${count} new jobs found.`, destination: run.searchIds[0] ? "/jobs?searchId=" + encodeURIComponent(run.searchIds[0]) : "/settings" });
        }
      }
    }
    if (pref.resumeUpdates) {
      const resumes = await prisma.resume.findMany({ where: { userId, OR: [
        { processingCompletedAt: { gte: since } }, { processingFailedAt: { gte: since } },
      ], processingStatus: { in: ["COMPLETED", "FAILED"] } }, select: { id: true, processingStatus: true, processingCompletedAt: true, processingFailedAt: true } });
      for (const resume of resumes) {
        const date = resume.processingStatus === "COMPLETED" ? resume.processingCompletedAt : resume.processingFailedAt;
        notices.push({ eventKey: `resume:${resume.id}:${date?.toISOString()}`, category: "RESUME",
          title: resume.processingStatus === "COMPLETED" ? "Resume analysis ready" : "Resume processing failed",
          body: resume.processingStatus === "COMPLETED" ? "Review your updated profile." : "Open Resume to review the error and retry.",
          destination: "/resume#resume-" + encodeURIComponent(resume.id) });
      }
    }
    if (pref.applicationReminders) {
      const due = await prisma.application.findMany({ where: { userId, status: { in: ["APPLIED", "SCREENING", "INTERVIEW"] },
        appliedAt: { lte: new Date(now.getTime() - 7 * 86_400_000) } }, include: { job: { select: { title: true } } } });
      for (const application of due) notices.push({ eventKey: `follow-up:${application.id}:${application.appliedAt?.toISOString()}`,
        category: "APPLICATION_REMINDER", title: "Application follow-up", body: `Review your application for ${application.job.title}.`,
        destination: "/applications#application-" + encodeURIComponent(application.id) });
    }
    await this.publish(userId, notices, pref.revision);
  }

  async reconcile() {
    let cursor: string | undefined;
    do {
      const users = await prisma.user.findMany({ orderBy: { id: "asc" }, take: 100, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: { id: true, createdAt: true } });
      await prisma.notificationPreference.createMany({ data: users.map((user) => ({ userId: user.id, createdAt: user.createdAt })), skipDuplicates: true });
      for (const user of users) await this.reconcileUser(user.id);
      cursor = users.length === 100 ? users.at(-1)?.id : undefined;
    } while (cursor);
  }
}
