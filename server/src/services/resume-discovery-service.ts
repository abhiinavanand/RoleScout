import type { JobSearch } from "@prisma/client";
import { prisma } from "../config/database.js";
import { enqueueJobDiscovery } from "../jobs/job-discovery-jobs.js";
import { createJobProviderRegistry } from "../providers/job-search/provider-registry.js";
import { JobRepository } from "../repositories/job-repository.js";
import { ResumeRepository } from "../repositories/resume-repository.js";
import { candidateProfileSchema } from "../types/profile.js";
import { AppError } from "../utils/errors.js";
import { toStoredSearchFilters } from "./search-filters.js";
import { planResumeSearch, planResumeSearches } from "./resume-search-planner.js";
import { resolveSearchLocation } from "./resolve-search-location.js";

type SearchStore = Pick<JobRepository, "createSearch" | "createResumeSearch" | "createResumeLocationSearch">;
type ProfileStore = Pick<ResumeRepository, "getProfile">;

export class ResumeDiscoveryService {
  constructor(
    private readonly searches: SearchStore = new JobRepository(prisma),
    private readonly profiles: ProfileStore = new ResumeRepository(prisma),
    private readonly enqueue: (payload: { searchId: string }) => Promise<unknown> = enqueueJobDiscovery,
    private readonly providerAvailable: () => boolean = () => createJobProviderRegistry().capabilities.some((item) => item.configured),
  ) {}

  async preview(userId: string): Promise<{ plan: ReturnType<typeof planResumeSearch>; plannedLocations: number; providerAvailable: boolean }> {
    const profile = await this.profiles.getProfile(userId);
    const parsed = profile ? candidateProfileSchema.parse(profile) : null;
    return { plan: parsed ? planResumeSearch(parsed) : null, plannedLocations: parsed ? planResumeSearches(parsed).length : 0, providerAvailable: this.providerAvailable() };
  }

  async startForUser(userId: string): Promise<JobSearch> {
    const profile = await this.profiles.getProfile(userId);
    if (!profile) throw new AppError(422, "PROFILE_INCOMPLETE", "Add a target role to your profile before discovering jobs.");
    const plans = planResumeSearches(candidateProfileSchema.parse(profile));
    if (!plans.length) throw new AppError(422, "PROFILE_INCOMPLETE", "Add a target role to your profile before discovering jobs.");
    this.requireProvider();
    let firstSearch: JobSearch | null = null;
    for (const candidatePlan of plans) {
      const plan = await resolveSearchLocation(userId, candidatePlan);
      const search = await this.searches.createSearch(userId, plan.query, plan.location || undefined, toStoredSearchFilters(plan));
      firstSearch ??= search;
      await this.enqueue({ searchId: search.id });
    }
    return firstSearch!;
  }

  async startForResume(userId: string, resumeId: string): Promise<JobSearch | null> {
    const profile = await this.profiles.getProfile(userId);
    const plans = profile ? planResumeSearches(candidateProfileSchema.parse(profile)) : [];
    if (!plans.length || !this.providerAvailable()) return null;
    let firstSearch: JobSearch | null = null;
    for (const candidatePlan of plans) {
      let plan;
      try { plan = await resolveSearchLocation(userId, candidatePlan); }
      catch (error) {
        if (error instanceof AppError && error.code === "LOCATION_REQUIRED") continue;
        throw error;
      }
      const search: JobSearch = firstSearch === null
        ? await this.searches.createResumeSearch(userId, resumeId, plan.query, plan.location || undefined, toStoredSearchFilters(plan))
        : await this.searches.createResumeLocationSearch(userId, resumeId, plan.query, plan.location || undefined, toStoredSearchFilters(plan));
      firstSearch ??= search;
      await this.enqueue({ searchId: search.id });
    }
    return firstSearch;
  }

  private requireProvider(): void {
    if (!this.providerAvailable()) throw new AppError(503, "JOB_PROVIDER_UNAVAILABLE", "Configure a job source before starting discovery.");
  }
}
