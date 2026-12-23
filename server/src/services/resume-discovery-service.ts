import type { JobSearch } from "@prisma/client";
import { prisma } from "../config/database.js";
import { enqueueJobDiscovery } from "../jobs/job-discovery-jobs.js";
import { createJobProviderRegistry } from "../providers/job-search/provider-registry.js";
import { JobRepository } from "../repositories/job-repository.js";
import { ResumeRepository } from "../repositories/resume-repository.js";
import { candidateProfileSchema } from "../types/profile.js";
import { AppError } from "../utils/errors.js";
import { toStoredSearchFilters } from "./search-filters.js";
import { planResumeSearch, planResumeSearches, suggestedSearchRoles } from "./resume-search-planner.js";
import { resumeFactsSchema } from "./resume-facts.js";
import { resolveSearchLocation } from "./resolve-search-location.js";
import type { CandidateProfileData } from "../types/profile.js";
import { isDiscoveryEnabled, requireDiscoveryEnabled } from "./discovery-control.js";

type SearchStore = Pick<JobRepository, "createProfileSearch" | "createResumeSearch" | "createResumeLocationSearch">;
type ProfileStore = Pick<ResumeRepository, "getProfile" | "getLatestSuccessfulAnalysis">;

export class ResumeDiscoveryService {
  constructor(
    private readonly searches: SearchStore = new JobRepository(prisma),
    private readonly profiles: ProfileStore = new ResumeRepository(prisma),
    private readonly enqueue: (payload: { searchId: string }) => Promise<unknown> = enqueueJobDiscovery,
    private readonly providerAvailable: () => boolean = () => createJobProviderRegistry().capabilities.some((item) => item.configured),
  ) {}

  private async planningData(userId: string) {
    const profile = await this.profiles.getProfile(userId);
    const parsed = profile ? candidateProfileSchema.parse(profile) : null;
    const analysis = await this.profiles.getLatestSuccessfulAnalysis(userId);
    const facts = analysis ? resumeFactsSchema.safeParse(analysis.facts) : null;
    const suggestions = facts?.success ? { suggestedRoles: facts.data.suggestedRoles, experienceLevel: facts.data.experienceLevel } : {};
    return { profile: parsed, suggestions };
  }

  async preview(userId: string) {
    const { profile, suggestions } = await this.planningData(userId);
    const plans = profile ? planResumeSearches(profile, suggestions) : [];
    const suggestedRoles = profile ? suggestedSearchRoles(profile, suggestions) : [];
    return { plan: profile ? planResumeSearch(profile, suggestions) : null, plans, suggestedRoles,
      plannedLocations: new Set(plans.map((plan) => `${plan.locationKind}:${plan.location}`)).size,
      providerAvailable: this.providerAvailable() };
  }

  async startForUser(userId: string, preferences?: Pick<CandidateProfileData["preferences"], "targetRoles" | "locations" | "experienceLevels">, onSearch?: (id: string) => Promise<void>): Promise<JobSearch> {
    await requireDiscoveryEnabled();
    const { profile, suggestions } = await this.planningData(userId);
    if (!profile) throw new AppError(422, "PROFILE_INCOMPLETE", "Add a target role to your profile before discovering jobs.");
    const levelPlans = preferences?.experienceLevels.map((level) => planResumeSearches({
      ...profile, preferences: { ...profile.preferences, ...preferences, experienceLevels: [level] },
    }, suggestions)) ?? [];
    const plans = preferences
      ? Array.from({ length: Math.max(0, ...levelPlans.map((items) => items.length)) }, (_, index) =>
        levelPlans.flatMap((items) => items[index] ? [{ ...items[index], strictExperience: true, strictLocation: true }] : []))
        .flat().slice(0, 10)
      : planResumeSearches(profile, suggestions);
    if (!plans.length) throw new AppError(422, "PROFILE_INCOMPLETE", "Add a target role to your profile before discovering jobs.");
    this.requireProvider();
    let firstSearch: JobSearch | null = null;
    const resolvedPlans = preferences ? await Promise.all(plans.map((plan) => resolveSearchLocation(userId, plan))) : null;
    if (resolvedPlans?.some((plan) => plan.locationKind === "custom")) {
      throw new AppError(422, "LOCATION_UNRESOLVED", "Choose a recognized city, country, Remote or Worldwide for scheduled discovery.");
    }
    for (const [index, candidatePlan] of plans.entries()) {
      const plan = resolvedPlans?.[index] ?? await resolveSearchLocation(userId, candidatePlan);
      const search = await this.searches.createProfileSearch(userId, plan.query, plan.location || undefined, toStoredSearchFilters(plan));
      firstSearch ??= search;
      if (onSearch) await onSearch(search.id);
      if (search.processingStatus === "PENDING") await this.enqueue({ searchId: search.id });
    }
    return firstSearch!;
  }

  async startForResume(userId: string, resumeId: string): Promise<JobSearch | null> {
    if (!await isDiscoveryEnabled()) return null;
    const { profile, suggestions } = await this.planningData(userId);
    const plans = profile ? planResumeSearches(profile, suggestions).filter((plan) => profile.preferences.targetRoles.length > 0
      || (!/^Junior\b/i.test(plan.query) && !/\bIntern$/i.test(plan.query))) : [];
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
      if (search.processingStatus === "PENDING") await this.enqueue({ searchId: search.id });
    }
    return firstSearch;
  }

  private requireProvider(): void {
    if (!this.providerAvailable()) throw new AppError(503, "JOB_PROVIDER_UNAVAILABLE", "Configure a job source before starting discovery.");
  }
}
