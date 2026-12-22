import type { RequestHandler } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../config/database.js";
import { AppError } from "../utils/errors.js";
import { RecommendationService } from "../modules/recommendations/recommendation-service.js";
import { JobRepository } from "../repositories/job-repository.js";
import { ResumeRepository } from "../repositories/resume-repository.js";
import { SavedJobRepository } from "../repositories/saved-job-repository.js";
import { ApplicationRepository } from "../repositories/application-repository.js";
import { recommendationListSchema } from "../types/recommendations.js";

const service = new RecommendationService(
  new ResumeRepository(prisma),
  new JobRepository(prisma),
  new SavedJobRepository(prisma),
  new ApplicationRepository(prisma),
);

function publicJob(job: {
  id: string; externalId: string; source: string; title: string; companyName: string; companyUrl: string | null; jobUrl: string;
  location: string | null; employmentType: string | null; workplaceType: string | null; description: string;
  salaryMin: number | null; salaryMax: number | null; salaryCurrency: string | null; salaryPeriod: string | null;
  postedAt: Date | null; expiresAt: Date | null; sourceUrl: string | null; createdAt: Date; updatedAt: Date;
}) {
  return job;
}

export const listRecommendations: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const { page, pageSize } = recommendationListSchema.parse(request.query);
    const result = await service.listForUser(request.user.id, page, pageSize);
    const ids = result.recommendations.map((item) => item.job.id);
    const since = new Date(Date.now() - 7 * 86_400_000);
    const [viewed, recent] = await Promise.all([
      prisma.jobView.findMany({ where: { userId: request.user.id, jobId: { in: ids } }, select: { jobId: true } })
        .catch((error: unknown) => {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") return [];
          throw error;
        }),
      prisma.job.findMany({ where: { id: { in: ids },
        searchResults: { some: { search: { userId: request.user.id, createdAt: { gte: since } } },
          none: { search: { userId: request.user.id, createdAt: { lt: since } } } } }, select: { id: true } }),
    ]);
    const viewedIds = new Set(viewed.map((item) => item.jobId));
    const recentIds = new Set(recent.map((item) => item.id));
    response.json({
      success: true,
      data: {
        recommendations: result.recommendations.map((item) => ({ job: publicJob(item.job), match: item.match,
          state: { ...item.state, viewed: viewedIds.has(item.job.id), isNew: recentIds.has(item.job.id) && !viewedIds.has(item.job.id) } })),
        pagination: { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages, evaluatedJobs: result.evaluatedJobs },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const markRecommendationViewed: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const id = z.string().min(1).max(100).parse(request.params.id);
    const job = await prisma.job.findFirst({ where: { id, OR: [
      { searchResults: { some: { search: { userId: request.user.id } } } },
      { savedJobs: { some: { userId: request.user.id } } },
      { applications: { some: { userId: request.user.id } } },
    ] }, select: { id: true } });
    if (!job) throw new AppError(404, "JOB_NOT_FOUND", "Job not found.");
    await prisma.jobView.createMany({ data: [{ userId: request.user.id, jobId: id }], skipDuplicates: true });
    response.json({ success: true, data: { viewed: true } });
  } catch (error) { next(error); }
};
