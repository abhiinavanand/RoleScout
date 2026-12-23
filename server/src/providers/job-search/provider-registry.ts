import { z } from "zod";
import { env } from "../../config/env.js";
import { AdzunaJobSearchProvider } from "./adzuna-provider.js";
import { ApifyLinkedInJobSearchProvider, apifyFieldMapSchema } from "./apify-linkedin-provider.js";
import { CompanyBoardProvider } from "./company-board-provider.js";
import { loadCompanyBoards } from "./company-board-registry.js";
import type { JobSearchProvider } from "./job-search-provider.js";
import { JobSearchOrchestrator } from "./job-search-orchestrator.js";
import { SerpApiJobSearchProvider } from "./serpapi-provider.js";
import { RedisProviderRateLimiter } from "./provider-rate-limiter.js";
import { bullRedisConnection } from "../../queues/queue-config.js";
import { reserveProviderRequest } from "../../services/provider-quota-service.js";

type ProviderConfig = Pick<typeof env,
  "JOB_SEARCH_API_KEY" | "ADZUNA_APP_ID" | "ADZUNA_APP_KEY" | "ADZUNA_COUNTRY" |
  "APIFY_API_TOKEN" | "APIFY_LINKEDIN_ACTOR_ID" | "APIFY_LINKEDIN_INPUT_TEMPLATE" |
  "APIFY_LINKEDIN_FIELD_MAP" | "APIFY_MAX_CHARGE_USD" | "JOB_COMPANY_BOARDS" |
  "JOB_PROVIDER_CONCURRENCY" | "JOB_PROVIDER_REQUEST_BUDGET" | "JOB_PROVIDER_TIMEOUT_MS" | "JOB_PROVIDER_RATE_LIMITS"
  | "SERPAPI_ESTIMATED_REQUEST_USD" | "ADZUNA_ESTIMATED_REQUEST_USD"
>;

export type ProviderCapability = {
  provider: string;
  name: string;
  configured: boolean;
  scope: "search" | "company-board";
  status: "ready" | "missing_configuration" | "invalid_configuration";
  missingConfiguration: string[];
  geography: string;
};

function missing(config: ProviderConfig, keys: Array<keyof ProviderConfig>): string[] {
  return keys.filter((key) => !config[key]);
}

function parseObject(value: string): unknown | null {
  try { return JSON.parse(value) as unknown; } catch { return null; }
}

export function createJobProviderRegistry(config: ProviderConfig = env): {
  provider: JobSearchOrchestrator;
  capabilities: ProviderCapability[];
} {
  const providers: JobSearchProvider[] = [];
  const capabilities: ProviderCapability[] = [];

  const serpMissing = missing(config, ["JOB_SEARCH_API_KEY"]);
  capabilities.push({ provider: "serpapi-google-jobs", name: "Google Jobs via SerpAPI", configured: serpMissing.length === 0, scope: "search", status: serpMissing.length ? "missing_configuration" : "ready", missingConfiguration: serpMissing, geography: "Provider-supported locations" });
  if (config.JOB_SEARCH_API_KEY) providers.push(new SerpApiJobSearchProvider(config.JOB_SEARCH_API_KEY));

  const adzunaMissing = missing(config, ["ADZUNA_APP_ID", "ADZUNA_APP_KEY"]);
  capabilities.push({ provider: "adzuna", name: "Adzuna", configured: adzunaMissing.length === 0, scope: "search", status: adzunaMissing.length ? "missing_configuration" : "ready", missingConfiguration: adzunaMissing, geography: `Country ${config.ADZUNA_COUNTRY.toUpperCase()} only` });
  if (!adzunaMissing.length) providers.push(new AdzunaJobSearchProvider(config.ADZUNA_APP_ID!, config.ADZUNA_APP_KEY!, config.ADZUNA_COUNTRY));

  const apifyMissing = missing(config, ["APIFY_API_TOKEN", "APIFY_LINKEDIN_ACTOR_ID", "APIFY_LINKEDIN_INPUT_TEMPLATE", "APIFY_LINKEDIN_FIELD_MAP"]);
  const fieldMap = config.APIFY_LINKEDIN_FIELD_MAP ? apifyFieldMapSchema.safeParse(parseObject(config.APIFY_LINKEDIN_FIELD_MAP)) : null;
  const inputTemplate = config.APIFY_LINKEDIN_INPUT_TEMPLATE ? parseObject(config.APIFY_LINKEDIN_INPUT_TEMPLATE.replaceAll("{{query}}", "query").replaceAll("{{location}}", "location").replaceAll("{{limit}}", "20")) : null;
  const apifyValid = apifyMissing.length === 0 && fieldMap?.success === true && inputTemplate !== null;
  capabilities.push({ provider: "apify-linkedin", name: "LinkedIn via Apify", configured: apifyValid, scope: "search", status: apifyMissing.length ? "missing_configuration" : apifyValid ? "ready" : "invalid_configuration", missingConfiguration: apifyMissing, geography: "Actor-dependent; verify its supported regions" });
  if (apifyValid && fieldMap?.success) {
    providers.push(new ApifyLinkedInJobSearchProvider(config.APIFY_LINKEDIN_ACTOR_ID!, config.APIFY_API_TOKEN!, config.APIFY_LINKEDIN_INPUT_TEMPLATE!, fieldMap.data, config.APIFY_MAX_CHARGE_USD));
  }

  const boardRegistry = loadCompanyBoards(config.JOB_COMPANY_BOARDS);
  for (const platform of ["greenhouse", "lever", "ashby"] as const) {
    const boards = boardRegistry.boards.filter((board) => board.provider === platform);
    capabilities.push({ provider: platform, name: platform[0].toUpperCase() + platform.slice(1), configured: false, scope: "company-board", status: !boardRegistry.valid ? "invalid_configuration" : boards.length ? "ready" : "missing_configuration", missingConfiguration: !boardRegistry.valid || boards.length ? [] : ["JOB_COMPANY_BOARDS"], geography: "Configured company boards only" });
    for (const board of boards) {
      const provider = new CompanyBoardProvider(board);
      providers.push(provider);
      capabilities.push({ provider: provider.source, name: `${board.companyName} (${platform[0].toUpperCase() + platform.slice(1)})`, configured: true, scope: "company-board", status: "ready", missingConfiguration: [], geography: "Configured company board only" });
    }
  }
  const rateLimitConfig: unknown = JSON.parse(config.JOB_PROVIDER_RATE_LIMITS);
  const rateLimits = z.record(z.string().regex(/^[a-z-]+$/), z.number().int().min(0).max(60_000)).parse(rateLimitConfig);
  return {
    provider: new JobSearchOrchestrator(providers, {
      maxConcurrentProviders: config.JOB_PROVIDER_CONCURRENCY,
      maxProviderRequests: config.JOB_PROVIDER_REQUEST_BUDGET,
      requestTimeoutMs: config.JOB_PROVIDER_TIMEOUT_MS,
      retryCount: 1,
    }, new RedisProviderRateLimiter(bullRedisConnection, rateLimits), reserveProviderRequest, config.APIFY_MAX_CHARGE_USD,
      { serpapi: config.SERPAPI_ESTIMATED_REQUEST_USD, adzuna: config.ADZUNA_ESTIMATED_REQUEST_USD }),
    capabilities,
  };
}
