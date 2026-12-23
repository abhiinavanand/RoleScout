import "dotenv/config";
import { z } from "zod";

const optionalConfiguredValue = z.preprocess((value) => value === "" ? undefined : value, z.string().min(1).optional());

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(32),
  CLIENT_URL: z.string().url(),
  RESUME_STORAGE_PATH: z.string().min(1).default("./storage/resumes"),
  MAX_RESUME_SIZE_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  OPENAI_API_KEY: optionalConfiguredValue,
  OPENAI_MODEL: z.string().min(1).default("gpt-4o-mini"),
  GEMINI_API_KEY: optionalConfiguredValue,
  GEMINI_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  GOOGLE_OAUTH_CLIENT_ID: optionalConfiguredValue,
  GOOGLE_OAUTH_CLIENT_SECRET: optionalConfiguredValue,
  GOOGLE_OAUTH_REDIRECT_URI: optionalConfiguredValue,
  GOOGLE_GMAIL_REDIRECT_URI: optionalConfiguredValue,
  OAUTH_TOKEN_ENCRYPTION_KEY: optionalConfiguredValue,
  AI_APPLICATION_DAILY_REQUEST_LIMIT: z.coerce.number().int().min(0).max(1000).default(5),
  RESUME_AI_PROVIDER: z.enum(["openai", "gemini", "none"]).default("openai"),
  RESUME_AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(20000),
  RESUME_AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(256).max(8192).default(3000),
  AI_RESUME_DAILY_REQUEST_LIMIT: z.coerce.number().int().min(0).max(10000).default(20),
  AI_JOB_DAILY_REQUEST_LIMIT: z.coerce.number().int().min(0).max(10000).default(50),
  AI_JOB_ANALYSIS_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  JOB_SEARCH_API_KEY: optionalConfiguredValue,
  JOB_SEARCH_PROVIDER: z.enum(["serpapi"]).default("serpapi"),
  ADZUNA_APP_ID: optionalConfiguredValue,
  ADZUNA_APP_KEY: optionalConfiguredValue,
  ADZUNA_COUNTRY: z.string().regex(/^[a-z]{2}$/).default("in"),
  APIFY_API_TOKEN: optionalConfiguredValue,
  APIFY_LINKEDIN_ACTOR_ID: optionalConfiguredValue,
  APIFY_LINKEDIN_INPUT_TEMPLATE: optionalConfiguredValue,
  APIFY_LINKEDIN_FIELD_MAP: optionalConfiguredValue,
  APIFY_MAX_CHARGE_USD: z.coerce.number().positive().default(0.25),
  JOB_COMPANY_BOARDS: z.string().default("[]"),
  JOB_PROVIDER_CONCURRENCY: z.coerce.number().int().min(1).max(6).default(2),
  JOB_PROVIDER_REQUEST_BUDGET: z.coerce.number().int().min(1).max(100).default(20),
  DISCOVERY_ENABLED: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  JOB_PROVIDER_DAILY_REQUEST_LIMIT: z.coerce.number().int().min(0).max(1000000).default(100),
  JOB_PROVIDER_ACCOUNT_DAILY_REQUEST_LIMIT: z.coerce.number().int().min(0).max(1000000).default(20),
  JOB_PROVIDER_DAILY_BUDGET_USD: z.coerce.number().min(0).max(1000000).default(0),
  JOB_PROVIDER_ACCOUNT_DAILY_BUDGET_USD: z.coerce.number().min(0).max(1000000).default(0),
  SERPAPI_ESTIMATED_REQUEST_USD: z.coerce.number().min(0).max(10000).default(0),
  ADZUNA_ESTIMATED_REQUEST_USD: z.coerce.number().min(0).max(10000).default(0),
  APIFY_DAILY_BUDGET_USD: z.coerce.number().min(0).max(1000000).default(0),
  APIFY_ACCOUNT_DAILY_BUDGET_USD: z.coerce.number().min(0).max(1000000).default(0),
  JOB_PROVIDER_RATE_LIMITS: z.string().default('{"serpapi-google-jobs":1000,"adzuna":1000,"apify-linkedin":2000,"greenhouse":250,"lever":250,"ashby":250}'),
  JOB_PROVIDER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(120000),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(20),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
}).superRefine((values, context) => {
  if (values.NODE_ENV === "production" && values.AUTH_SECRET.toLowerCase().includes("replace-with")) {
    context.addIssue({ code: "custom", path: ["AUTH_SECRET"], message: "AUTH_SECRET must be a generated production secret." });
  }
});

export const env = environmentSchema.parse(process.env);
