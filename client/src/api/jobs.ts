import { apiRequest } from "./client";

export type Job = {
  id: string;
  externalId: string;
  source: string;
  provenance?: Array<{ source: string; externalId: string; jobUrl: string }>;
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
  postedAt: string | null;
  expiresAt: string | null;
  sourceUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export type JobSearchInput = {
  query: string;
  location?: string;
  locationKind?: "city" | "region" | "country" | "custom" | "worldwide";
  locationCountryCode?: string;
  remote?: boolean;
  employmentType?: string;
  experienceLevel?: string;
  providers?: string[];
  page?: number;
  limit?: number;
  targetResults?: number;
};

export type Pagination = { page: number; limit: number; hasNextPage: boolean; total?: number };
export type SearchResponse = { jobs: Job[]; pagination: Pagination };
export type ProviderExecution = {
  provider: string;
  status: "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  resultCount: number;
  durationMs: number;
  attempts: number;
  httpRequests: number;
  startedAt?: string;
  errorCode?: string;
  coverage?: "EXHAUSTED" | "TARGET_REACHED" | "BUDGET_LIMITED" | "DEPTH_LIMITED" | "UNKNOWN";
  eligibleCount?: number;
  rejectionCounts?: {
    remoteMismatch?: number;
    employmentMismatch?: number;
    countryMismatch?: number;
    cityMismatch?: number;
  };
};
export type ProviderCapability = { provider: string; name: string; configured: boolean; scope: "search" | "company-board"; status: "ready" | "missing_configuration" | "invalid_configuration"; missingConfiguration: string[]; geography: string; lastExecution: { status: string; resultCount: number; completedAt: string | null } | null };
export type MatchDimension = { score: number | null; weight: number; available: boolean; reason: string };
export type SkillsMatchDimension = MatchDimension & { matched: string[]; missing: string[] };
export type MatchResult = {
  score: number;
  technicalScore: number | null;
  suitabilityNote: string | null;
  confidence: number;
  breakdown: {
    skills: SkillsMatchDimension;
    experience: MatchDimension;
    role: MatchDimension;
    location: MatchDimension;
    employmentType: MatchDimension;
    salary: MatchDimension;
  };
};
export type ApplicationStatus = "SAVED" | "APPLIED" | "SCREENING" | "INTERVIEW" | "OFFER" | "REJECTED" | "WITHDRAWN";
export type Recommendation = { job: Job; match: MatchResult; state: { saved: boolean; applicationStatus: ApplicationStatus | null; isNew?: boolean; viewed?: boolean } };
export const markRecommendationViewed = (id: string) => apiRequest<{ viewed: boolean }>(`/recommendations/jobs/${encodeURIComponent(id)}/view`, { method: "POST" });

export const searchJobs = (input: JobSearchInput, signal?: AbortSignal, idempotencyKey?: string) => apiRequest<{ searchId: string; processingStatus: string; jobId?: string }>("/jobs/search", { method: "POST", body: JSON.stringify(input), signal, headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined });
export const getProviderCapabilities = () => apiRequest<{ providers: ProviderCapability[] }>("/jobs/providers");
export const getSearchStatus = (id: string) => apiRequest<{ id: string; location: string | null; processingStatus: string; processingErrorCode: string | null; createdAt: string; processingStartedAt: string | null; processingCompletedAt: string | null; resultCount: number; providerExecutions: ProviderExecution[] }>(`/searches/${id}/status`);
export const getSearchResults = (id: string, page: number, limit = 20, source?: string) => apiRequest<SearchResponse & { search: { id: string; query: string; location: string | null; filters: Record<string, unknown>; processingStatus: string; processingErrorCode: string | null; providerExecutions: ProviderExecution[] } }>(`/searches/${encodeURIComponent(id)}/results?${new URLSearchParams({ page: String(page), limit: String(limit), ...(source ? { source } : {}) })}`);
export const listJobs = (params: Record<string, string | number | undefined>) => apiRequest<SearchResponse>(`/jobs?${new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]))}`);
export const getJob = (id: string) => apiRequest<{ job: Job }>(`/jobs/${id}`);
export const getJobMatch = (id: string) => apiRequest<MatchResult>(`/jobs/${id}/match`);
export const prepareApplicationMaterials = (id: string) => apiRequest<{ coverLetter: string; tailoredSummary: string; reviewNotes: string[] }>(`/jobs/${id}/application-materials`, { method: "POST" });
export const listRecommendations = (page = 1, pageSize = 20) => apiRequest<{ recommendations: Recommendation[]; pagination: { page: number; pageSize: number; total: number; totalPages: number; evaluatedJobs: number } }>(`/recommendations/jobs?page=${page}&pageSize=${pageSize}`);
export const listSearches = () => apiRequest<{ searches: Array<{ id: string; sourceResumeId?: string | null; query: string; location: string | null; filters: Record<string, unknown>; unsupportedFilters: string[]; processingStatus: string; resultCount: number; createdAt: string; processingStartedAt: string | null; processingCompletedAt: string | null }> }>("/searches");
export const cancelSearch = (id: string) => apiRequest<{ cancelled: boolean }>(`/searches/${encodeURIComponent(id)}/cancel`, { method: "POST" });
export const cancelPendingSearches = () => apiRequest<{ cancelledCount: number }>("/searches/cancel-pending", { method: "POST" });
export const deleteSearch = (id: string) => apiRequest<{ deleted: boolean }>(`/searches/${id}`, { method: "DELETE" });
