import type { JobSearch } from "@prisma/client";
import { prisma } from "../config/database.js";
import { enqueueJobDiscovery } from "../jobs/job-discovery-jobs.js";
import { createJobProviderRegistry } from "../providers/job-search/provider-registry.js";
import { JobRepository } from "../repositories/job-repository.js";
import { ResumeRepository } from "../repositories/resume-repository.js";
import { candidateProfileSchema } from "../types/profile.js";
import { AppError } from "../utils/errors.js";
import { toStoredSearchFilters } from "./search-filters.js";
import { planResumeSearch } from "./resume-search-planner.js";

type SearchStore = Pick<JobRepository, "createSearch" | "createResumeSearch">;
type ProfileStore = Pick<ResumeRepository, "getProfile">;

export class ResumeDiscoveryService {
  constructor(
    private readonly searches: SearchStore = new JobRepository(prisma),
    private readonly profiles: ProfileStore = new ResumeRepository(prisma),
    private readonly enqueue: (payload: { searchId: string }) => Promise<unknown> = enqueueJobDiscovery,
    private readonly providerAvailable: () => boolean = () => createJobProviderRegistry().capabilities.some((item) => item.configured),
  ) {}

  async preview(userId: string): Promise<{ plan: ReturnType<typeof planResumeSearch>; providerAvailable: boolean }> {
    const profile = await this.profiles.getProfile(userId);
    return { plan: profile ? planResumeSearch(candidateProfileSchema.parse(profile)) : null, providerAvailable: this.providerAvailable() };
  }

  async startForUser(userId: string): Promise<JobSearch> {
    const profile = await this.profiles.getProfile(userId);
    if (!profile) throw new AppError(422, "PROFILE_INCOMPLETE", "Add a target role to your profile before discovering jobs.");
    const plan = planResumeSearch(candidateProfileSchema.parse(profile));
    if (!plan) throw new AppError(422, "PROFILE_INCOMPLETE", "Add a target role to your profile before discovering jobs.");
    this.requireProvider();
    const search = await this.searches.createSearch(userId, plan.query, plan.location || undefined, toStoredSearchFilters(plan));
    await this.enqueue({ searchId: search.id });
    return search;
  }

  async startForResume(userId: string, resumeId: string): Promise<JobSearch | null> {
    const profile = await this.profiles.getProfile(userId);
    const plan = profile ? planResumeSearch(candidateProfileSchema.parse(profile)) : null;
    if (!plan || !this.providerAvailable()) return null;
    const search = await this.searches.createResumeSearch(userId, resumeId, plan.query, plan.location || undefined, toStoredSearchFilters(plan));
    await this.enqueue({ searchId: search.id });
    return search;
  }

  private requireProvider(): void {
    if (!this.providerAvailable()) throw new AppError(503, "JOB_PROVIDER_UNAVAILABLE", "Configure a job source before starting discovery.");
  }
}
