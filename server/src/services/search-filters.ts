import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { employmentTypeSchema, experienceLevelSchema, type JobSearchParams } from "../types/jobs.js";

const storedSearchFiltersSchema = z.object({
  remote: z.boolean().nullable().optional(),
  employmentType: z.preprocess((value) => value === "Full-time" ? "FULL_TIME" : value === "Part-time" ? "PART_TIME" : value === "Contract" ? "CONTRACTOR" : value === "Internship" ? "INTERN" : value, employmentTypeSchema.nullable().optional()),
  experienceLevel: z.preprocess((value) => value === "Entry level" ? "ENTRY_LEVEL" : value === "Mid-level" ? "MID_LEVEL" : value === "Senior level" ? "SENIOR_LEVEL" : value, experienceLevelSchema.nullable().optional()),
  strictExperience: z.boolean().optional(),
  strictLocation: z.boolean().optional(),
  providers: z.array(z.string().min(1).max(120)).min(1).max(50).optional(),
  locationKind: z.enum(["city", "region", "country", "custom", "worldwide"]).optional(),
  locationCountryCode: z.string().regex(/^[A-Z]{2}$/).optional(),
  page: z.number().int().positive().optional(),
  limit: z.number().int().positive().optional(),
  targetResults: z.number().int().refine((value) => [50, 100, 250, 500].includes(value)).optional(),
}).passthrough();

type StoredSearchFilters = z.infer<typeof storedSearchFiltersSchema>;

export function toStoredSearchFilters(search: JobSearchParams): Prisma.InputJsonValue {
  return {
    ...(search.remote !== undefined ? { remote: search.remote } : {}),
    ...(search.employmentType ? { employmentType: search.employmentType } : {}),
    ...(search.experienceLevel ? { experienceLevel: search.experienceLevel } : {}),
    ...(search.strictExperience ? { strictExperience: true } : {}),
    ...(search.strictLocation ? { strictLocation: true } : {}),
    ...(search.providers ? { providers: search.providers } : {}),
    ...(search.locationKind ? { locationKind: search.locationKind } : {}),
    ...(search.locationCountryCode ? { locationCountryCode: search.locationCountryCode } : {}),
    page: search.page,
    limit: search.limit,
    ...(search.targetResults ? { targetResults: search.targetResults } : {}),
  };
}

export function normalizeStoredSearchFilters(filters: unknown): Partial<Omit<JobSearchParams, "query" | "location">> {
  const parsed: StoredSearchFilters = storedSearchFiltersSchema.parse(filters);
  return {
    ...(parsed.remote !== null && parsed.remote !== undefined ? { remote: parsed.remote } : {}),
    ...(parsed.employmentType !== null && parsed.employmentType !== undefined ? { employmentType: parsed.employmentType } : {}),
    ...(parsed.experienceLevel !== null && parsed.experienceLevel !== undefined ? { experienceLevel: parsed.experienceLevel } : {}),
    ...(parsed.strictExperience !== undefined ? { strictExperience: parsed.strictExperience } : {}),
    ...(parsed.strictLocation !== undefined ? { strictLocation: parsed.strictLocation } : {}),
    ...(parsed.providers ? { providers: parsed.providers } : {}),
    ...(parsed.locationKind ? { locationKind: parsed.locationKind } : {}),
    ...(parsed.locationCountryCode ? { locationCountryCode: parsed.locationCountryCode } : {}),
    ...(parsed.page !== undefined ? { page: parsed.page } : {}),
    ...(parsed.limit !== undefined ? { limit: parsed.limit } : {}),
    ...(parsed.targetResults !== undefined ? { targetResults: parsed.targetResults } : {}),
  };
}

export function parseHistoricalSearchFilters(value: unknown): { filters: Partial<Omit<JobSearchParams, "query" | "location">>; unsupportedFilters: string[] } {
  const record = z.record(z.string(), z.unknown()).safeParse(value);
  if (!record.success) return { filters: {}, unsupportedFilters: ["stored filters"] };
  const raw = record.data;
  const filters: Partial<Omit<JobSearchParams, "query" | "location">> = {};
  const unsupportedFilters: string[] = [];
  if (typeof raw.remote === "boolean") filters.remote = raw.remote;
  else if (raw.remote != null) unsupportedFilters.push("remote preference");
  if (raw.employmentType != null) {
    const employment = storedSearchFiltersSchema.shape.employmentType.safeParse(raw.employmentType);
    if (employment.success && employment.data) filters.employmentType = employment.data;
    else unsupportedFilters.push("employment type");
  }
  if (raw.experienceLevel != null) {
    const experience = storedSearchFiltersSchema.shape.experienceLevel.safeParse(raw.experienceLevel);
    if (experience.success && experience.data) filters.experienceLevel = experience.data;
    else unsupportedFilters.push("experience level");
  }
  if (raw.providers != null) {
    const providers = storedSearchFiltersSchema.shape.providers.safeParse(raw.providers);
    if (providers.success && providers.data) filters.providers = providers.data;
    else unsupportedFilters.push("providers");
  }
  if (raw.locationKind != null) {
    const kind = storedSearchFiltersSchema.shape.locationKind.safeParse(raw.locationKind);
    if (kind.success) filters.locationKind = kind.data;
    else unsupportedFilters.push("location type");
  }
  if (raw.locationCountryCode != null) {
    const country = storedSearchFiltersSchema.shape.locationCountryCode.safeParse(raw.locationCountryCode);
    if (country.success) filters.locationCountryCode = country.data;
    else unsupportedFilters.push("location country");
  }
  for (const key of ["page", "limit", "targetResults"] as const) {
    const parsed = (key === "targetResults" ? storedSearchFiltersSchema.shape.targetResults : z.number().int().positive()).safeParse(raw[key]);
    if (parsed.success) filters[key] = parsed.data;
    else if (raw[key] != null) unsupportedFilters.push(key);
  }
  return { filters, unsupportedFilters };
}
