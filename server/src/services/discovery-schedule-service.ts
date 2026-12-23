import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../config/database.js";
import { jobDiscoveryQueue } from "../queues/queue-config.js";
import { ResumeDiscoveryService } from "./resume-discovery-service.js";
import { AppError } from "../utils/errors.js";
import { isDiscoveryEnabled, requireDiscoveryEnabled } from "./discovery-control.js";

export const schedulePreferencesSchema = z.object({
  targetRoles: z.array(z.string().trim().min(1).max(100)).min(1).max(3),
  locations: z.array(z.string().trim().min(1).max(100)).min(1).max(3),
  experienceLevels: z.array(z.enum(["entry", "mid", "senior"])).min(1).max(3),
});
export const scheduleInputSchema = z.object({
  enabled: z.boolean(), paused: z.boolean(),
  cadence: z.enum(["daily", "three_days", "weekly"]),
  preferences: schedulePreferencesSchema,
});
type ScheduleInput = z.infer<typeof scheduleInputSchema>;
const intervals = { daily: 1, three_days: 3, weekly: 7 };
export function nextDiscoveryRun(cadence: ScheduleInput["cadence"], now: Date): Date {
  return new Date(now.getTime() + intervals[cadence] * 86_400_000);
}

export class DiscoveryScheduleService {
  private readonly discovery = new ResumeDiscoveryService();

  async get(userId: string) {
    const schedule = await prisma.discoverySchedule.findUnique({ where: { userId } });
    if (!schedule) return null;
    const searches = await prisma.jobSearch.findMany({
      where: { userId, id: { in: schedule.lastSearchIds } },
      select: { id: true, processingStatus: true },
    });
    const newJobs = schedule.lastRunAt && searches.length ? await prisma.job.count({
      where: {
        searchResults: {
          some: { searchId: { in: searches.map((search) => search.id) } },
          none: { search: { userId, createdAt: { lt: schedule.lastRunAt } } },
        },
      },
    }) : 0;
    const { attemptId: _attempt, leaseExpiresAt: _lease, ...publicSchedule } = schedule;
    return { ...publicSchedule, newJobs, searchStatuses: searches.map((search) => search.processingStatus),
      discoveryPaused: !await isDiscoveryEnabled() || await jobDiscoveryQueue.isPaused() };
  }

  async save(userId: string, input: ScheduleInput) {
    for (let retry = 0; retry < 5; retry++) {
      const existing = await prisma.discoverySchedule.findUnique({ where: { userId } });
      const unchanged = existing && existing.enabled && !existing.paused && input.enabled && !input.paused && existing.cadence === input.cadence;
      const nextRunAt = input.enabled && !input.paused
        ? unchanged && existing.nextRunAt ? existing.nextRunAt : nextDiscoveryRun(input.cadence, new Date())
        : null;
      if (existing) {
        const updated = await prisma.discoverySchedule.updateMany({
          where: { userId, revision: existing.revision }, data: { ...input, nextRunAt, revision: { increment: 1 } },
        });
        if (updated.count) return this.get(userId);
      } else {
        try {
          await prisma.discoverySchedule.create({ data: { userId, ...input, nextRunAt } });
          return this.get(userId);
        } catch (error) {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
        }
      }
    }
    throw new AppError(409, "SCHEDULE_CHANGED", "Discovery settings changed. Please try again.");
  }

  async run(userId: string, scheduledAt?: Date): Promise<void> {
    if (scheduledAt && !await isDiscoveryEnabled()) return;
    await requireDiscoveryEnabled();
    if (await jobDiscoveryQueue.isPaused()) {
      if (scheduledAt) return;
      throw new AppError(409, "DISCOVERY_PAUSED", "Discovery processing is paused. Try again when it is available.");
    }
    const now = new Date();
    const schedule = await prisma.discoverySchedule.findUnique({ where: { userId } });
    if (!schedule) throw new AppError(422, "SCHEDULE_REQUIRED", "Save discovery settings first.");
    const cadence = scheduleInputSchema.shape.cadence.parse(schedule.cadence);
    const preferences = schedulePreferencesSchema.parse(schedule.preferences);
    const attemptId = randomUUID();
    // Advance before starting work. A crashed attempt is skipped, and missed intervals never form a backlog.
    const claim = await prisma.$transaction(async (tx) => {
      const result = await tx.discoverySchedule.updateMany({
      where: { userId, revision: schedule.revision, OR: [{ attemptId: null }, { leaseExpiresAt: { lt: now } }],
        ...(scheduledAt ? { enabled: true, paused: false, nextRunAt: { equals: scheduledAt, lte: now } } : {}) },
      data: { attemptId, revision: { increment: 1 }, leaseExpiresAt: new Date(now.getTime() + 600_000), lastRunAt: now,
        lastStatus: "starting", lastSearchIds: [], ...(scheduledAt ? { nextRunAt: nextDiscoveryRun(cadence, now) } : {}) },
      });
      if (result.count) await tx.discoveryRun.create({ data: { id: attemptId, userId, startedAt: now } });
      return result;
    });
    if (!claim.count) {
      if (!scheduledAt) throw new AppError(409, "DISCOVERY_RUNNING", "A discovery run is already being prepared.");
      return;
    }
    try {
      await this.discovery.startForUser(userId, preferences, async (id) => {
        const updated = await prisma.$transaction(async (tx) => {
          const result = await tx.discoverySchedule.updateMany({
            where: { userId, attemptId }, data: { lastSearchIds: { push: id } },
          });
          if (result.count) await tx.discoveryRun.update({ where: { id: attemptId }, data: { searchIds: { push: id } } });
          return result;
        });
        if (!updated.count) throw new Error("Discovery claim expired.");
      });
      await prisma.$transaction([
        prisma.discoverySchedule.updateMany({ where: { userId, attemptId },
          data: { lastStatus: "queued", attemptId: null, leaseExpiresAt: null } }),
        prisma.discoveryRun.update({ where: { id: attemptId }, data: { state: "queued" } }),
      ]);
    } catch (error) {
      await prisma.$transaction([
        prisma.discoverySchedule.updateMany({ where: { userId, attemptId },
          data: { lastStatus: error instanceof AppError ? error.code : "DISCOVERY_FAILED", attemptId: null, leaseExpiresAt: null } }),
        prisma.discoveryRun.update({ where: { id: attemptId }, data: { state: "failed" } }),
      ]);
      if (!scheduledAt) throw error;
    }
  }

  async tick(): Promise<void> {
    if (!await isDiscoveryEnabled()) return;
    await prisma.discoveryRun.updateMany({ where: { state: "starting", startedAt: { lt: new Date(Date.now() - 600_000) } },
      data: { state: "interrupted" } });
    await prisma.discoverySchedule.updateMany({
      where: { attemptId: { not: null }, leaseExpiresAt: { lt: new Date() } },
      data: { attemptId: null, leaseExpiresAt: null, lastStatus: "interrupted" },
    });
    if (await jobDiscoveryQueue.isPaused()) return;
    const due = await prisma.discoverySchedule.findMany({
      where: { enabled: true, paused: false, nextRunAt: { lte: new Date() } },
      select: { userId: true, nextRunAt: true }, orderBy: { nextRunAt: "asc" }, take: 100,
    });
    for (const schedule of due) {
      if (schedule.nextRunAt) await this.run(schedule.userId, schedule.nextRunAt);
    }
  }
}
