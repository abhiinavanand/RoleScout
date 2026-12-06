import { z } from "zod";
import { env } from "../../config/env.js";
import { AdzunaJobSearchProvider } from "./adzuna-provider.js";
import { ApifyLinkedInJobSearchProvider, apifyFieldMapSchema } from "./apify-linkedin-provider.js";
import { CompanyBoardProvider, companyBoardSchema } from "./company-board-provider.js";
import type { JobSearchProvider } from "./job-search-provider.js";
import { JobSearchOrchestrator } from "./job-search-orchestrator.js";
import { SerpApiJobSearchProvider } from "./serpapi-provider.js";
import { RedisProviderRateLimiter } from "./provider-rate-limiter.js";
import { bullRedisConnection } from "../../queues/queue-config.js";

type ProviderConfig = Pick<typeof env,
  "JOB_SEARCH_API_KEY" | "ADZUNA_APP_ID" | "ADZUNA_APP_KEY" | "ADZUNA_COUNTRY" |
  "APIFY_API_TOKEN" | "APIFY_LINKEDIN_ACTOR_ID" | "APIFY_LINKEDIN_INPUT_TEMPLATE" |
  "APIFY_LINKEDIN_FIELD_MAP" | "APIFY_MAX_CHARGE_USD" | "JOB_COMPANY_BOARDS" |
  "JOB_PROVIDER_CONCURRENCY" | "JOB_PROVIDER_REQUEST_BUDGET" | "JOB_PROVIDER_TIMEOUT_MS" | "JOB_PROVIDER_RATE_LIMITS"
>;

export type ProviderCapability = { provider: string; configured: boolean; scope: "search" | "company-board" };

export function createJobProviderRegistry(config: ProviderConfig = env): {
  provider: JobSearchOrchestrator;
  capabilities: ProviderCapability[];
} {
  const providers: JobSearchProvider[] = [];
  const capabilities: ProviderCapability[] = [];

  capabilities.push({ provider: "serpapi-google-jobs", configured: Boolean(config.JOB_SEARCH_API_KEY), scope: "search" });
  if (config.JOB_SEARCH_API_KEY) providers.push(new SerpApiJobSearchProvider(config.JOB_SEARCH_API_KEY));

  const adzunaConfigured = Boolean(config.ADZUNA_APP_ID && config.ADZUNA_APP_KEY);
  capabilities.push({ provider: "adzuna", configured: adzunaConfigured, scope: "search" });
  if (config.ADZUNA_APP_ID && config.ADZUNA_APP_KEY) {
    providers.push(new AdzunaJobSearchProvider(config.ADZUNA_APP_ID, config.ADZUNA_APP_KEY, config.ADZUNA_COUNTRY));
  }

  const apifyConfigured = Boolean(config.APIFY_API_TOKEN && config.APIFY_LINKEDIN_ACTOR_ID && config.APIFY_LINKEDIN_INPUT_TEMPLATE && config.APIFY_LINKEDIN_FIELD_MAP);
  capabilities.push({ provider: "apify-linkedin", configured: apifyConfigured, scope: "search" });
  if (config.APIFY_API_TOKEN && config.APIFY_LINKEDIN_ACTOR_ID && config.APIFY_LINKEDIN_INPUT_TEMPLATE && config.APIFY_LINKEDIN_FIELD_MAP) {
    const fields: unknown = JSON.parse(config.APIFY_LINKEDIN_FIELD_MAP);
    providers.push(new ApifyLinkedInJobSearchProvider(
      config.APIFY_LINKEDIN_ACTOR_ID, config.APIFY_API_TOKEN, config.APIFY_LINKEDIN_INPUT_TEMPLATE,
      apifyFieldMapSchema.parse(fields), config.APIFY_MAX_CHARGE_USD,
    ));
  }

  const boardConfig: unknown = JSON.parse(config.JOB_COMPANY_BOARDS);
  const boards = z.array(companyBoardSchema).max(50).parse(boardConfig);
  const rateLimitConfig: unknown = JSON.parse(config.JOB_PROVIDER_RATE_LIMITS);
  const rateLimits = z.record(z.string().regex(/^[a-z-]+$/), z.number().int().min(0).max(60_000)).parse(rateLimitConfig);
  for (const board of boards) {
    const provider = new CompanyBoardProvider(board);
    providers.push(provider);
    capabilities.push({ provider: provider.source, configured: true, scope: "company-board" });
  }
  return {
    provider: new JobSearchOrchestrator(providers, {
      maxConcurrentProviders: config.JOB_PROVIDER_CONCURRENCY,
      maxProviderRequests: config.JOB_PROVIDER_REQUEST_BUDGET,
      requestTimeoutMs: config.JOB_PROVIDER_TIMEOUT_MS,
      retryCount: 1,
    }, new RedisProviderRateLimiter(bullRedisConnection, rateLimits)),
    capabilities,
  };
}
