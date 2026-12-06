import { z } from "zod";
import type { Prisma } from "@prisma/client";

export const employmentTypeSchema = z.enum(["FULL_TIME", "PART_TIME", "CONTRACTOR", "INTERN"]);
export const experienceLevelSchema = z.enum(["ENTRY_LEVEL", "MID_LEVEL", "SENIOR_LEVEL"]);

export const jobSearchSchema = z.object({
  query: z.string().trim().min(1).max(200),
  location: z.string().trim().max(200).optional().default(""),
  locationKind: z.enum(["city", "region", "country", "custom", "worldwide"]).optional(),
  locationCountryCode: z.string().regex(/^[A-Z]{2}$/).optional(),
  remote: z.boolean().optional(),
  employmentType: employmentTypeSchema.optional(),
  experienceLevel: experienceLevelSchema.optional(),
  providers: z.array(z.string().min(1).max(120)).min(1).max(50).optional(),
  page: z.coerce.number().int().min(1).max(100).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
  targetResults: z.coerce.number().int().refine((value) => [50, 100, 250, 500].includes(value)).optional(),
});

export const persistedJobFiltersSchema = z.object({
  keyword: z.string().trim().max(200).optional(),
  location: z.string().trim().max(200).optional(),
  workplaceType: z.string().trim().max(50).optional(),
  employmentType: z.string().trim().max(50).optional(),
  source: z.string().trim().max(50).optional(),
  page: z.coerce.number().int().min(1).max(100).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export type JobSearchParams = z.infer<typeof jobSearchSchema>;

export type NormalizedJob = {
  externalId: string;
  source: string;
  title: string;
  companyName: string;
  companyUrl: string | null;
  jobUrl: string;
  location: string | null;
  employmentType: string | null;
  workplaceType: string | null;
  description: string;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  postedAt: Date | null;
  expiresAt: Date | null;
  sourceUrl: string | null;
  rawData: Prisma.InputJsonValue | null;
  provenance?: Array<{ source: string; externalId: string; jobUrl: string }>;
};

export type ProviderJob = {
  source?: string;
  externalId: string;
  title: string;
  companyName: string;
  companyUrl?: string;
  jobUrl: string;
  location?: string;
  employmentType?: string;
  workplaceType?: string;
  description?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: string;
  postedAt?: string;
  expiresAt?: string;
  sourceUrl?: string;
  rawData?: Prisma.InputJsonValue;
};

export type ProviderSearchResult = {
  jobs: ProviderJob[];
  hasNextPage: boolean;
  total?: number;
  executions?: ProviderExecution[];
  coverage?: "EXHAUSTED" | "TARGET_REACHED" | "BUDGET_LIMITED" | "DEPTH_LIMITED" | "UNKNOWN";
};

export type ProviderExecution = {
  provider: string;
  status: "COMPLETED" | "FAILED" | "CANCELLED";
  resultCount: number;
  durationMs: number;
  attempts: number;
  httpRequests: number;
  errorCode?: string;
  coverage?: "EXHAUSTED" | "TARGET_REACHED" | "BUDGET_LIMITED" | "DEPTH_LIMITED" | "UNKNOWN";
};
