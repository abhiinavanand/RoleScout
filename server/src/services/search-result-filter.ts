import type { JobSearchParams, NormalizedJob, ProviderJob } from "../types/jobs.js";
import { deduplicateAcrossProviders, deduplicateJobs, normalizeProviderJob } from "./job-normalizer.js";
import { jobLocationCountryCode } from "./job-location-country.js";
import { normalizeLocationAlias } from "./location-search-service.js";
import { extractJobSeniority } from "../modules/matching/matching.utils.js";

export type SearchResultCounts = {
  fetched: number;
  invalidUrl: number;
  duplicateSource: number;
  duplicateListing: number;
  remoteMismatch: number;
  employmentMismatch: number;
  countryMismatch: number;
  cityMismatch: number;
  keywordMismatch: number;
  experienceMismatch?: number;
  eligible: number;
};

export function filterSearchJobs(providerJobs: ProviderJob[], search: JobSearchParams, defaultSource: string): {
  jobs: NormalizedJob[];
  counts: SearchResultCounts;
} {
  const normalized = providerJobs.map((job) => normalizeProviderJob(job, job.source ?? defaultSource));
  const withUrl = normalized.filter((job) => job.jobUrl);
  const uniqueSource = deduplicateJobs(withUrl);
  const uniqueListing = deduplicateAcrossProviders(uniqueSource);
  const requestedCity = ["region", "country", "worldwide", "custom"].includes(search.locationKind ?? "")
    ? "" : normalizeLocationAlias(search.location?.split(",")[0] ?? "").toLowerCase();
  const counts: SearchResultCounts = {
    fetched: providerJobs.length,
    invalidUrl: normalized.length - withUrl.length,
    duplicateSource: withUrl.length - uniqueSource.length,
    duplicateListing: uniqueSource.length - uniqueListing.length,
    remoteMismatch: 0,
    employmentMismatch: 0,
    countryMismatch: 0,
    cityMismatch: 0,
    keywordMismatch: 0,
    ...(search.strictExperience ? { experienceMismatch: 0 } : {}),
    eligible: 0,
  };
  const jobs = uniqueListing.filter((job) => {
    if (search.strictExperience && search.experienceLevel) {
      const level = extractJobSeniority(job.title, job.description);
      const expected = { ENTRY_LEVEL: "entry", MID_LEVEL: "mid", SENIOR_LEVEL: "senior" }[search.experienceLevel];
      if (level !== expected) {
        counts.experienceMismatch = (counts.experienceMismatch ?? 0) + 1;
        return false;
      }
    }
    if (search.remote && job.workplaceType !== "REMOTE") { counts.remoteMismatch += 1; return false; }
    if (search.employmentType && job.employmentType !== search.employmentType) { counts.employmentMismatch += 1; return false; }
    const listedCountry = jobLocationCountryCode(job.location ?? undefined);
    if (search.strictLocation && search.locationKind !== "worldwide" && search.locationCountryCode && !listedCountry) {
      counts.countryMismatch += 1;
      return false;
    }
    if (search.locationCountryCode && listedCountry && listedCountry !== search.locationCountryCode) { counts.countryMismatch += 1; return false; }
    if (requestedCity && requestedCity !== "remote" && !(search.remote && job.workplaceType === "REMOTE")) {
      if (!job.location || !normalizeLocationAlias(job.location).toLowerCase().includes(requestedCity)) {
        counts.cityMismatch += 1;
        return false;
      }
    }
    return true;
  });
  counts.eligible = jobs.length;
  return { jobs, counts };
}
