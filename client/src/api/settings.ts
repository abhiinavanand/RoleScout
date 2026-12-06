import { apiRequest } from "./client";

type Usage = { requests: number; inputTokens: number; outputTokens: number; dailyLimit: number; remaining: number };
export type IntegrationStatus = {
  ai: { provider: "openai" | "gemini" | "none"; configured: boolean; model: string | null; missingConfiguration: string[]; jobAnalysisEnabled: boolean; resume: Usage; job: Usage; application: Usage };
  locations: { configured: boolean; count: number; source: string; defaultCountryCode: string | null; missingConfiguration: string[] };
};

export const getIntegrationStatus = () => apiRequest<IntegrationStatus>("/settings/status");
