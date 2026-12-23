import { apiRequest } from "./client";

type Usage = { requests: number; inputTokens: number; outputTokens: number; dailyLimit: number; remaining: number };
export type DiscoveryUsage = { day: string; discoveryEnabled: boolean; requests: number; requestLimit: number; remainingRequests: number; apifyReservedUsd: number; apifyLimitUsd: number; remainingApifyUsd: number; totalReservedUsd: number; totalLimitUsd: number; remainingUsd: number; globalRequestLimitReached: boolean; globalApifyLimitReached: boolean };
export type IntegrationStatus = {
  discovery: DiscoveryUsage;
  ai: { provider: "openai" | "gemini" | "none"; configured: boolean; model: string | null; missingConfiguration: string[]; jobAnalysisEnabled: boolean; resume: Usage; job: Usage; application: Usage };
  locations: { configured: boolean; count: number; source: string; defaultCountryCode: string | null; missingConfiguration: string[] };
};

export const getIntegrationStatus = () => apiRequest<IntegrationStatus>("/settings/status");
