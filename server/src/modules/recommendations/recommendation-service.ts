import type { ApplicationStatus, CandidateProfile, Job } from "@prisma/client";
import { AppError } from "../../utils/errors.js";
import { candidateProfileSchema, type CandidateProfileData } from "../../types/profile.js";
import { calculateMatch } from "../matching/matching.engine.js";
import type { MatchResult } from "../matching/matching.types.js";
import { canonicalJobUrl } from "../../services/job-normalizer.js";

const RECOMMENDATION_BATCH_SIZE = 100;

export type RecommendationState = {
  saved: boolean;
  applicationStatus: ApplicationStatus | null;
};

export type Recommendation = {
  job: Job;
  match: MatchResult;
  state: RecommendationState;
};

export type RecommendationPage = {
  recommendations: Recommendation[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  evaluatedJobs: number;
};

type ProfileStore = { getProfile(userId: string): Promise<CandidateProfile | null> };
type JobStore = { listForRecommendationsBatch(userId: string, limit: number, cursor?: string): Promise<Job[]> };
type SavedJobStore = { listJobIdsForUser(userId: string, jobIds: string[]): Promise<string[]> };
type ApplicationStore = { listStatusesForUser(userId: string, jobIds: string[]): Promise<Array<{ jobId: string; status: ApplicationStatus }>> };

export class RecommendationService {
  constructor(
    private readonly profiles: ProfileStore,
    private readonly jobs: JobStore,
    private readonly savedJobs: SavedJobStore,
    private readonly applications: ApplicationStore,
  ) {}

  async listForUser(userId: string, page: number, pageSize: number): Promise<RecommendationPage> {
    const profile = await this.profiles.getProfile(userId);
    if (!profile) throw new AppError(422, "PROFILE_INCOMPLETE", "Complete your profile to get personalized recommendations.");
    const candidate = candidateProfileSchema.parse(profile);
    if (!hasSufficientProfile(candidate)) throw new AppError(422, "PROFILE_INCOMPLETE", "Complete your profile to get personalized recommendations.");

    const seenVacancies = new Set<string>();
    const requestedCount = page * pageSize;
    const ranked: Array<{ job: Job; match: MatchResult }> = [];
    let cursor: string | undefined;
    let evaluatedJobs = 0;
    let total = 0;
    let batch: Job[];
    do {
      batch = await this.jobs.listForRecommendationsBatch(userId, RECOMMENDATION_BATCH_SIZE, cursor);
      evaluatedJobs += batch.length;
      for (const job of batch) {
        if (!job.title.trim() || !job.description.trim()
          || candidate.preferences.excludedCompanies.some((company) => company.toLowerCase() === job.companyName.toLowerCase())
          || candidate.preferences.excludedKeywords.some((keyword) => `${job.title} ${job.description}`.toLowerCase().includes(keyword.toLowerCase()))) continue;
        const vacancy = `${canonicalJobUrl(job.jobUrl)}|${job.companyName.trim().toLowerCase()}|${job.title.trim().toLowerCase()}`;
        if (seenVacancies.has(vacancy)) continue;
        seenVacancies.add(vacancy);
        total += 1;
        ranked.push({ job, match: calculateMatch(candidate, job) });
      }
      ranked.sort((left, right) => right.match.score - left.match.score
        || (right.job.postedAt?.getTime() ?? 0) - (left.job.postedAt?.getTime() ?? 0)
        || left.job.id.localeCompare(right.job.id));
      ranked.length = Math.min(ranked.length, requestedCount);
      cursor = batch.at(-1)?.id;
    } while (batch.length === RECOMMENDATION_BATCH_SIZE);
    const start = (page - 1) * pageSize;
    const selected = ranked.slice(start);
    const [savedJobIds, applicationStates] = await Promise.all([
      this.savedJobs.listJobIdsForUser(userId, selected.map((item) => item.job.id)),
      this.applications.listStatusesForUser(userId, selected.map((item) => item.job.id)),
    ]);
    const savedJobSet = new Set(savedJobIds);
    const applicationByJobId = new Map(applicationStates.map((application) => [application.jobId, application.status]));
    return {
      recommendations: selected.map((item) => ({ ...item, state: { saved: savedJobSet.has(item.job.id), applicationStatus: applicationByJobId.get(item.job.id) ?? null } })),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
      evaluatedJobs,
    };
  }
}

function hasSufficientProfile(profile: CandidateProfileData): boolean {
  return profile.skills.length > 0 || Boolean(profile.headline?.trim()) || profile.experience.length > 0;
}
