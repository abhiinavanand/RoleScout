# RoleScout

RoleScout is a full-stack job discovery and matching platform that turns a reviewed resume and candidate preferences into personalized recommendations. It searches configured external sources, normalizes and deduplicates listings, explains compatibility, and supports application preparation and tracking. See `IMPLEMENTATION_PROGRESS.md` for verified integrations and remaining limitations.

## Features

- Secure email/password registration and login
- HTTP-only cookie sessions
- Protected dashboard and logout
- Express health endpoint
- PostgreSQL persistence through Prisma migrations
- Redis connection ready for future background work
- Responsive React frontend
- PDF and DOCX resume upload up to 10 MB
- Local private resume storage and server-side text extraction
- Candidate profile persistence and editing
- Gemini or OpenAI resume analysis with deterministic fallback and editable extracted facts
- Configurable Google Jobs, Apify LinkedIn, Adzuna, and company-board discovery
- Local worldwide GeoNames location autocomplete
- Normalized, persisted job feed with pagination and search history
- BullMQ/Redis workers for resume processing and job discovery
- Durable pending, processing, completed, and failed states with status endpoints
- Deterministic candidate-to-job match scoring with explainable breakdowns
- Saved jobs and user-owned application tracking
- User-specific analytics for applications, statuses, funnel rates, trends, and searches
- Optional Google sign-in and Gmail send-only connection; email applications require a verified employer address and explicit confirmation
- Public landing page and draft privacy and terms pages

## Tech Stack

React, TypeScript, Vite, React Router, TanStack Query, Tailwind CSS, Node.js, Express, Prisma, PostgreSQL, Redis, BullMQ, IORedis, Zod, bcryptjs, JWT, pdf-parse, Mammoth, and SerpApi's HTTP API.

## Prerequisites

Node.js 20+, npm 10+, PostgreSQL, and Redis. Docker is optional; see the local startup instructions below.

## Installation

```bash
npm install
```

For manual setup, copy `.env.example` to `server/.env` and set local database, Redis, and authentication values. `npm run dev:local` can create `server/.env` when missing.

## Environment Variables

Set `NODE_ENV`, `PORT`, `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET` (at least 32 characters), `CLIENT_URL`, `RESUME_STORAGE_PATH`, `MAX_RESUME_SIZE_BYTES`, and `WORKER_CONCURRENCY` in `server/.env`. Resume extraction selects `RESUME_AI_PROVIDER=openai|gemini|none`; configure the matching `OPENAI_API_KEY` or `GEMINI_API_KEY` and model, or use deterministic parsing when unavailable. `RESUME_AI_TIMEOUT_MS` and `RESUME_AI_MAX_OUTPUT_TOKENS` bound requests and responses. `AI_RESUME_DAILY_REQUEST_LIMIT` and `AI_JOB_DAILY_REQUEST_LIMIT` cap Redis-counted outbound AI attempts, including retries. `AI_JOB_ANALYSIS_ENABLED=false` by default; set it to `true` only when on-demand paid job requirement extraction is intended. Resume and job analyses use a versioned content-hash Redis cache. AI suggestions are stored separately from verified resume facts, and edited profile fields survive reparsing.

Authentication uses an HTTP-only JWT cookie with a seven-day expiration and a server-side per-user session version. Logging out increments that version and invalidates all active sessions for the user, including sessions on other devices. Existing tokens are never logged.

For job discovery, configure any supported source. `JOB_SEARCH_API_KEY` enables SerpAPI Google Jobs; `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` enable Adzuna; the Apify LinkedIn adapter requires `APIFY_API_TOKEN`, `APIFY_LINKEDIN_ACTOR_ID`, `APIFY_LINKEDIN_INPUT_TEMPLATE`, and `APIFY_LINKEDIN_FIELD_MAP`. `JOB_COMPANY_BOARDS` is a JSON array of `{ "provider": "greenhouse" | "lever" | "ashby", "boardId": "...", "companyName": "..." }` records; it configures specific company boards, not global search. All keys stay server-side. Unconfigured sources are disabled. Search returns a configuration error if none are enabled.

Set provider configuration in `server/.env` and restart the API and worker. Use `JOB_SEARCH_API_KEY` for SerpAPI; `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, and the supported two-letter `ADZUNA_COUNTRY` for Adzuna; or all four `APIFY_*` values above for an Actor you are authorized to run. `APIFY_LINKEDIN_INPUT_TEMPLATE` must be an Actor-specific JSON object with `{{query}}`, `{{location}}`, and `{{limit}}` placeholders inside JSON string values. `APIFY_LINKEDIN_FIELD_MAP` maps required `id`, `title`, `company`, and `url` keys to the Actor's dataset fields. For company boards, set `JOB_COMPANY_BOARDS` to a JSON array such as `[{"provider":"greenhouse","boardId":"company-slug","companyName":"Company"},{"provider":"lever","boardId":"company-slug","companyName":"Company","region":"eu"},{"provider":"ashby","boardId":"company-slug","companyName":"Company"}]`; replace slugs with real public board identifiers. The authenticated `GET /api/v1/jobs/providers` endpoint reports missing variable names, invalid optional configuration, geographic scope, and the last local search execution without revealing values. Configuration readiness does not mean live integration has been verified. Live testing can consume credits and needs explicit approval.

`JOB_PROVIDER_CONCURRENCY` limits simultaneous provider calls. `JOB_PROVIDER_REQUEST_BUDGET` (20 by default) caps actual outbound provider HTTP attempts per search, including pagination, retries, Apify run polling, dataset retrieval, and a best-effort Actor abort. `JOB_PROVIDER_TIMEOUT_MS` bounds each provider attempt. `JOB_PROVIDER_RATE_LIMITS` is a JSON map of provider platforms to minimum milliseconds between requests; Redis coordinates these slots across workers. A value of zero disables spacing for that platform. If Redis is unavailable, requests fail instead of bypassing the configured limit. `APIFY_MAX_CHARGE_USD` and a 30-second Actor runtime bound a configured Actor run; setting an Apify token and Actor is an administrative choice to enable potentially billable requests. The Actor input template must be valid JSON and may include `{{query}}`, `{{location}}`, and `{{limit}}` inside JSON string values. The field map is a JSON object mapping `id`, `title`, `company`, and `url` plus optional fields to Actor dataset property names. Provider tests use mocked HTTP responses; no live requests or paid credits were used during implementation.

Worldwide autocomplete uses the local PostgreSQL GeoNames import, with no external API credential. After applying migrations, run `python3 scripts/import-geonames.py /absolute/path/to/cities500.txt` from the repository root; rerunning updates matching GeoNames IDs. The script imports populated places, country names derived from ISO codes, and administrative code entries. The cities500 file does not include official administrative region names, so those entries display codes until a region-name dataset is supplied. Search uses PostgreSQL `pg_trgm` and prefix indexes. Keep the raw dataset outside Git. Location data © [GeoNames](https://www.geonames.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Discover requests a target of 100 jobs by default, with 50, 250, and 500 options. The target is divided among selected providers and is bounded by `JOB_PROVIDER_REQUEST_BUDGET` and `JOB_PROVIDER_TIMEOUT_MS`; it is not a guaranteed result count. SerpAPI returns at most 10 results per page, and Apify Actor runs are also bounded by `APIFY_MAX_CHARGE_USD`. Backend provider diagnostics distinguish exhausted pages, target reached, request budget limits, depth limits, and unknown provider stops. Load more reads already persisted search results and does not repeat provider requests. Blank manual locations use profile preferences, then the account default country; explicit locations take precedence.

## Starting PostgreSQL and Redis

For local development without Docker, install PostgreSQL and Redis locally (Postgres.app and Homebrew Redis are supported on macOS), then run:

```bash
npm install
npm run dev:local
```

This creates `server/.env` when missing, starts local PostgreSQL and Redis if needed, creates the development database, applies migrations, and starts the API, worker, and frontend. Local service data and logs are stored in ignored `.local/`; services started by this script continue running after the app stops. Visit `http://localhost:5173`.

Alternatively, use Docker for PostgreSQL and Redis:

```bash
docker compose up -d postgres redis
```

## Database Migrations

```bash
npm run prisma:generate --workspace server
cd server && npx prisma migrate deploy --schema prisma/schema.prisma
```

For local schema development, use `npm run prisma:migrate --workspace server`.

## Resume Processing

Authenticated users can upload PDF or DOCX files from `/resume`. Uploads return `202 Accepted` after the file and pending database record are created. The API enqueues only the resume ID; a separate worker extracts text, parses it, and saves the validated `CandidateProfile`. Poll `GET /api/v1/resumes/:id/status` until processing is complete. Files are held in the private local directory configured by `RESUME_STORAGE_PATH`; only safe storage keys are persisted in PostgreSQL.

Resume uploads are limited to 10 MB by default. MIME type, extension, and basic file signatures are checked. Resume contents, extracted text, prompts, and secrets are not logged. External links found in resumes are stored but never fetched.

OpenAI and Gemini resume adapters request JSON, validate the returned profile with Zod, retry at most once for server errors and stop on quota or billing errors, and log token counts without resume text. Provider failures fall back to deterministic parsing. The default Gemini model is `gemini-3.5-flash-lite`; set `GEMINI_MODEL` to a `generateContent` capable model available to your API key. The Resume page reports the actual provider, model, fallback reason, and extraction counts. Candidate job preferences are edited on Profile and persist across resume reparsing. Preferences include target roles, industries, locations, work modes, employment types, experience levels, salary, relocation, and company/keyword exclusions. Matching uses selected roles, locations, work modes, employment types, relocation, and same-currency salary only when comparable listing data is present; excluded companies and keywords are omitted from recommendations. Industry and experience-level preferences are stored for later search planning and are not scored yet. Apply the additive `20261206110000_candidate_preferences` migration before starting the updated server.

Each processed resume also stores its extracted facts and extraction source separately from the editable profile. `GET /api/v1/resumes/:id/analysis` requires ownership; deleting a resume removes its analysis while retaining the candidate profile. Apply the additive `20261206111500_resume_analysis` migration with the other migrations.

Resume analysis now includes categorized skills, stated roles, experience, internships, education, projects, certifications, and seniority when present. Missing industries and suggestions stay empty. On successful resume processing, RoleScout builds a bounded search from the saved profile and queues one idempotent discovery search per resume when a job source is configured. Overview can preview and manually start a profile search after profile edits. Apply the additive `20261206113000_resume_driven_search` and `20261206114500_resume_facts` migrations. Recommendations rank persisted jobs using the user's profile; no fake jobs are generated.

The discovery worker checks persisted pending resume searches on startup and once per minute. It re-enqueues them with the same deterministic BullMQ job ID if queueing was interrupted. Reparse compares the current profile with its previous stored extraction, preserves user edited fields and preferences, and refreshes unchanged fields. Experience and education can be edited through labeled form fields.

Job details can prepare an editable cover letter and resume summary from known profile and listing facts. This deterministic draft is not saved, exported, or submitted; the user must review it before use.

## Resume and Profile API

- `POST /api/v1/resumes` — upload a multipart `resume` file
- `GET /api/v1/resumes` — list the authenticated user's resume metadata
- `GET /api/v1/resumes/:id` — read owned resume metadata
- `GET /api/v1/resumes/:id/status` — read asynchronous processing status and error code
- `DELETE /api/v1/resumes/:id` — delete an owned resume
- `GET /api/v1/profile` — read the authenticated user's candidate profile
- `PUT /api/v1/profile` — validate and update the candidate profile
- `POST /api/v1/profile/reparse` — explicitly regenerate the profile from the latest resume
- `GET /api/v1/resumes/:id/analysis` — review the stored extraction and whether AI or deterministic parsing produced it
- `GET /api/v1/profile/search-plan` — preview resume-driven search criteria and source availability
- `POST /api/v1/profile/discover` — queue a new search from the reviewed profile
- `POST /api/v1/jobs/:id/application-materials` — prepare an editable cover letter and summary

## Job Discovery

Each new search now stores ordered associations to its fetched jobs in `JobSearchResult`. Apply the non-destructive migration before starting the updated API and worker:

```bash
npm run prisma:generate --workspace server
cd server && npx prisma migrate deploy --schema prisma/schema.prisma
```

Historical searches have no result associations and therefore return zero results; no associations are invented. The authenticated `GET /api/v1/searches/:id/results?page=1&limit=20` endpoint returns that search's processing state, jobs, and exact fetched-result count. It enforces search ownership. Deleting a search cascades only to its associations, leaving shared jobs, saved jobs, and applications intact. The existing global `GET /api/v1/jobs` remains available for other features.

Worker attempts claim a search with an attempt ID and a three-minute lease using a conditional database update. `COMPLETED` and `CANCELLED` searches are terminal: retries read existing results without calling providers. An owner-scoped cancellation invalidates the attempt, stops the provider through claim renewal, preserves published results, and excludes the search from recovery. Deletion removes the history entry; it does not delete shared jobs, saved jobs or applications. A stalled retry waits for the current attempt to complete or its lease to expire before reclaiming it. Only the current attempt can commit results or change status. Transient failures return to `PENDING` until the final queue attempt; terminal failures become `FAILED`. Search history tolerates legacy filter values, flags unsupported ones, and requires review before rerunning those criteria. New search requests continue to reject unsupported filters. Apply the additive search-cancellation migration before running the updated API or worker.

Multi-provider searches publish each provider's filtered results as it finishes. Search-specific result positions are appended, so earlier pages remain stable while later sources run. `GET /api/v1/searches/:id/status` reports queue/start/completion timestamps, available unique results, and per-provider diagnostics; the results endpoint serves available associations during processing and after partial failure. Discover shows a simple job count and progress message, checks status every two seconds while open, and search history links back to running searches. Workers continue independently when users navigate away. Structured worker logs record queue wait, provider duration, normalization, rejection reasons, and persistence time. Recovery skips completed providers and does not automatically start a second uncertain Apify run; an interrupted paid run is reported as a failure for review.

Google Jobs pagination uses SerpAPI's `next_page_token` up to the requested per-provider target and shared request budget. The API only paginates filtered, deduplicated jobs already fetched; it does not imply that additional provider results are available. Repeated tokens stop pagination. SerpAPI currently documents `start` as discontinued and `chips` as deprecated for Google Jobs ([provider documentation](https://serpapi.com/google-jobs-api)). Remote and experience terms are added to the provider query, with remote results additionally checked against explicit work-from-home evidence. Employment type is enforced against normalized provider schedule data. Experience levels are query hints because SerpAPI does not expose a reliable structured Google Jobs experience filter. Location is passed to the provider and non-remote results are checked against the requested city when one is supplied. Provider location labels may omit or vary the city, so some relevant jobs can be excluded.

SerpAPI can report a successful empty search with a `Fully empty` result state and an `error` message while omitting `jobs_results`. The adapter accepts that documented case and an explicit empty `jobs_results` array, but rejects other malformed successful responses ([status and error documentation](https://serpapi.com/api-status-and-error-codes)). Automated provider tests use mocked responses and do not spend API credits.

The `/jobs` page sends an authenticated search request to `POST /api/v1/jobs/search` with a per-submission `Idempotency-Key`. A retry of the same submission reuses its search ID and BullMQ job, avoiding duplicate provider requests. The API creates a pending search and returns `202 Accepted`; the job-discovery worker runs the deterministic planner, queries configured providers, validates and normalizes responses, deduplicates results, and upserts jobs into PostgreSQL. Poll `GET /api/v1/searches/:id/status` and read available jobs through `GET /api/v1/searches/:id/results` while providers are still running. The search ID and submitted filters are kept in the Discover URL and account-scoped session storage for navigation, pagination, refresh, and search-history reopening. An accepted POST can complete after navigation without losing the search ID. `GET /api/v1/jobs/:id` serves job details and the original provider URL.

The Phase 3 search worker now runs configured providers concurrently with bounded retries and partial success. `GET /api/v1/jobs/providers` lists configured source capabilities. New search requests may select configured source IDs in `providers`; omitted selection uses every configured source. Status and results endpoints return per-source execution status, provider attempts, and actual HTTP requests. Results support `source` filtering while preserving their search-specific order. Exact cross-provider openings with matching canonical URL, company, title, and location share a search result; their source identities are stored in `JobProvenance`. Historical jobs gain provenance when rediscovered without changing saved-job or application IDs. Existing saved jobs and applications are not merged or deleted. Apply the additive provider-execution and provenance migrations before using the updated worker.

Jobs use `source + externalId` as their primary identity. When a provider does not supply an ID, RoleScout uses a conservative fingerprint based on source, company, title, location, and job URL. Provider fields remain isolated from the internal `Job` model.

## Matching

`GET /api/v1/jobs/:id/match` calculates an authenticated user's match on demand from their candidate profile and the normalized job. The deterministic score uses centralized weights: skills 40%, experience 20%, role relevance 15%, location/work mode 10%, employment type 5%, and salary 10%. Unknown dimensions receive a neutral contribution so sparse listings do not appear near-perfect from one recognized skill. Evidence coverage produces a separate confidence value. When `AI_JOB_ANALYSIS_ENABLED=true` and an AI key is configured, bounded cached AI extraction can supply grounded job requirements for on-demand job details; the AI never chooses the numeric score. The job details page displays matched and missing recognized skills, unknown requirements, component scores, confidence, and explanations.

Matching scores are calculated on demand and are not persisted. Recommendation ranking uses deterministic extraction. AI job analysis is opt-in for selected job details and can refine the evidence used by the deterministic scorer; cached and uncached detail scores may differ from the recommendation score when this option is enabled.

## Application Management

The authenticated application tracker is available at `/applications` as a Kanban-style pipeline. Users can save jobs independently through `POST /api/v1/saved-jobs/:jobId`, or track an application from a job detail page. Application statuses are `SAVED`, `APPLIED`, `SCREENING`, `INTERVIEW`, `OFFER`, `REJECTED`, and `WITHDRAWN`; new tracked applications start as `SAVED`. Notes, applied dates, status updates, pagination, filtering, deletion, and ownership checks are supported. Moving an application to `APPLIED` automatically records the current date when no date is supplied, while later status changes preserve that date.

Application endpoints:

- `POST /api/v1/applications`
- `GET /api/v1/applications?status=INTERVIEW&page=1&pageSize=20`
- `GET /api/v1/applications/:id`
- `PATCH /api/v1/applications/:id`
- `DELETE /api/v1/applications/:id`
- `GET /api/v1/saved-jobs`
- `POST /api/v1/saved-jobs/:jobId`
- `DELETE /api/v1/saved-jobs/:jobId`

Applications and saved jobs use user/job uniqueness constraints so duplicate records cannot be created, including under concurrent requests. Automated submission, reminders, and notifications are intentionally outside Phase 6.

## Personalized Recommendations

Authenticated users can open `/recommendations` or call `GET /api/v1/recommendations/jobs?page=1&pageSize=20` to see persisted jobs ranked against their CandidateProfile. Recommendations reuse the deterministic matching engine used by the job-detail match panel; no LLM is used for ranking or explanations.

The endpoint evaluates a bounded set of up to 500 persisted jobs, sorts by match score, then posted date, then stable job ID, and paginates the ranked results. It does not call SerpApi or create recommendation records. Saved-job and application state is loaded for the authenticated user and included with each result. A profile with no meaningful headline, skills, or experience receives a safe profile-completion response instead of fabricated recommendations. If no persisted jobs are available, the response is an empty result and the UI directs the user to search for jobs.

## Analytics

Authenticated analytics are available at `GET /api/v1/analytics/overview?range=7d|30d|90d|all` and in the `/analytics` UI. Metrics are calculated from the authenticated user's persisted saved jobs, applications, and job searches. The dashboard includes status counts, daily application activity, saved-job/application/search summaries, and rates.

Rate formulas use the selected range and current application records: application rate is applications divided by saved jobs; interview, offer, and rejection rates are the corresponding current-status counts divided by applications. Rates return `null` and display “Not enough data” when the denominator is zero. New searches now have job associations, but the analytics `jobsDiscovered` metric still returns unavailable. Its calculation has not been updated to account for historical searches without associations and potential duplicates across searches.

Search history is user-owned and available at `/searches`, with reopen, rerun, cancel and delete actions. `POST /api/v1/searches/:id/cancel` cancels one owned search; `POST /api/v1/searches/cancel-pending` cancels all of the current user's queued and running searches. Both retain partial results. `DELETE /api/v1/searches/:id` permanently removes an owned history entry. Status and results routes enforce ownership. Queue payloads contain only durable IDs, use deterministic job IDs, retry three times with exponential backoff, and retain completed/failed BullMQ records for bounded periods. `WORKER_CONCURRENCY` controls each worker's concurrency.

## Running Backend

```bash
npm run dev --workspace server
```

The API runs at `http://localhost:4000`.

## Running the Worker

Run the API and worker as separate processes:

```bash
npm run worker --workspace server
```

The worker handles `resume-processing` and `job-discovery`, logs failures, marks final failures durably, and shuts down gracefully on `SIGTERM`/`SIGINT`. Redis and PostgreSQL must be available before starting either process.

## Running Frontend

```bash
npm run dev --workspace client
```

The client runs at `http://localhost:5173`.

## Testing

```bash
npm test
npm run build
npm run lint --workspace server
npm run lint --workspace client
cd server && npx prisma validate --schema prisma/schema.prisma
cd .. && npm run openapi:validate
```

The server suite covers matching, normalization, provider failures, authentication, ownership, scheduling and notifications. Provider tests mock `fetch`. PostgreSQL and Redis integration tests run only when their test URLs are set. Create a disposable local database named with the `rolescout_verify_` prefix and a dedicated local Redis instance, then run:

```bash
export DATABASE_URL='postgresql://test-user@localhost:5432/rolescout_verify_local'
export TEST_DATABASE_URL="$DATABASE_URL"
export REDIS_URL='redis://127.0.0.1:16379'
export TEST_REDIS_URL="$REDIS_URL"
export AUTH_SECRET='local-test-only-secret-at-least-32-characters'
export CLIENT_URL='http://localhost:5173'
export NODE_ENV=test
export RESUME_AI_PROVIDER=none
export AI_JOB_ANALYSIS_ENABLED=false
export JOB_SEARCH_API_KEY='' APIFY_API_TOKEN='' ADZUNA_APP_ID='' ADZUNA_APP_KEY=''
export OPENAI_API_KEY='' GEMINI_API_KEY='' JOB_COMPANY_BOARDS='[]'
npx prisma migrate deploy --schema server/prisma/schema.prisma
npm test
```

The test URLs must match the runtime URLs. Never point them at development or production services. CI provisions and discards its own services. See the [production readiness audit](./docs/production-readiness.md) for release blockers and spending limits.

## API documentation

The OpenAPI 3.0 document is available at [docs/openapi.json](./docs/openapi.json). It documents authentication, ownership-protected resources, validation and common error responses, health/readiness, and the Prometheus metrics endpoint. Validate it with `npm run openapi:validate`. A Swagger UI is not bundled so the API runtime remains dependency-light; import the document into Swagger Editor or another OpenAPI viewer.

## Architecture and deployment

```text
React/Vite frontend
        | HTTPS
        v
Express API ---- PostgreSQL
        |
        +-------- Redis
                     |
                     v
                  BullMQ
                     |
                     v
                  Worker ---- SerpApi
```

Deploy the frontend, API, and worker as independent processes. PostgreSQL and Redis should be managed external services in production. The API and worker share `DATABASE_URL`, `REDIS_URL`, and the validated environment configuration; only the API needs `CLIENT_URL`, while only the provider adapter needs the server-side job provider key. Run migrations as a release step before starting API/worker processes. The API's `TRUST_PROXY` value must match the number of trusted reverse-proxy hops so secure cookies and rate limiting observe the original request safely.

The production environment requires `NODE_ENV`, `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET`, and `CLIENT_URL`. Optional configuration includes `JOB_SEARCH_API_KEY`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `RESUME_STORAGE_PATH`, `MAX_RESUME_SIZE_BYTES`, `WORKER_CONCURRENCY`, rate limits, `TRUST_PROXY`, and `SHUTDOWN_TIMEOUT_MS`. Do not copy local secrets into deployment configuration or expose server-only values to the frontend.

`GET /api/v1/metrics` exposes bounded Prometheus text metrics for HTTP requests, HTTP errors, durations, queue outcomes, search attempts/failures, and resume attempts/failures. Labels are limited to method, route, status code, and job type; credentials, personal data, and resource IDs are never labels. Metrics are process-local, so production deployments should scrape each API/worker process or aggregate them at the infrastructure layer.

SerpAPI HTTP requests have a 15-second timeout and at most one conservative retry for transient network, rate-limit, or 5xx failures. Its pages and retries each consume the search's HTTP budget. Apify starts a bounded Actor run, waits for status at most three times, then reads a limited dataset; cancellation attempts to abort a running Actor. Apify provider calls are not automatically retried because another start could create a second billable run. BullMQ remains the durable retry boundary with three attempts and exponential backoff. Provider errors are classified without exposing raw responses or API keys.

Redis is currently used for BullMQ and readiness checks. A shared job-search response cache was not added: search results are already persisted asynchronously, and adding a cache would require an explicit freshness/invalidation policy across independently deployed workers and users. This avoids serving stale or incorrectly scoped results.

## Engineering trade-offs and limitations

RoleScout remains a modular monolith because its workflows share authentication, persistence, and matching boundaries. BullMQ isolates expensive resume/provider work from HTTP requests. Matching and recommendation ranking remain deterministic and explainable rather than LLM-controlled. Recommendation evaluation is capped at 500 persisted jobs, lists are paginated with a maximum page size of 50, uploads default to 10 MB, JSON requests are capped at 1 MB, and worker concurrency is configurable.

The local Docker Compose file provisions development dependencies, but live deployment, managed-service failover, and production HTTPS have not been verified in this workspace. The default CI validates Docker Compose configuration rather than launching a production stack. A real SerpApi key is required for live job discovery; tests use provider-boundary mocks.

## Production hardening

Production configuration is validated at startup. Use a generated `AUTH_SECRET`, set `NODE_ENV=production`, configure `TRUST_PROXY` only for the number of trusted reverse-proxy hops, and keep `RESUME_STORAGE_PATH` on private durable storage. The API uses Helmet, strict CORS, request limits and shared Redis rate counters in production.

Discovery is disabled by default. Both `DISCOVERY_ENABLED` and the database policy must permit execution. Global and account UTC request and estimated-spend limits apply to every search. Paid sources require configured pricing and budgets. See the [production audit](docs/production-readiness.md) and [release checklist](docs/production-deployment.md) before enabling them.

`AUTH_RATE_LIMIT_MAX_REQUESTS` limits failed password logins per IP within `RATE_LIMIT_WINDOW_MS`; successful logins do not consume that allowance. Registration and Google authorization starts have separate per-IP limits. Session checks, OAuth callbacks, and Google configuration checks use only the general API limit. A limited request returns HTTP 429 with `Retry-After`, which the login form displays as a countdown.

Use `/api/v1/health` for liveness and `/api/v1/health/ready` for readiness. Readiness checks PostgreSQL and Redis and returns HTTP 503 until both dependencies are available. API and worker shutdowns close HTTP/queue/Redis/Prisma resources with a bounded timeout.

Production images are defined by [server/Dockerfile](./server/Dockerfile) and [client/Dockerfile](./client/Dockerfile). Run Prisma migrations as a release step with `npx prisma migrate deploy --schema server/prisma/schema.prisma`; do not use `prisma db push` in production. CI runs builds, lint, tests, Prisma validation, and Docker Compose validation.

## Project Structure

`server/` contains the modular Express API, Prisma schema, authentication services, repositories, middleware, and configuration. `client/` contains the Vite React application, API layer, authentication state, routes, and pages. `docker-compose.yml` provides PostgreSQL and Redis for local development.

Matching, saved jobs, application tracking, recommendations, and analytics are implemented. Scheduled notifications and live verification of optional integrations remain separate work; see `IMPLEMENTATION_PROGRESS.md`.

## Phase 7A: Google sign-in and email applications

Google sign-in and Gmail consent are separate. Password login remains available. Gmail requests `openid email` for the connected address and **only** `https://www.googleapis.com/auth/gmail.send` for mailbox access; it does not request reading scopes. Tokens are encrypted server-side with AES-256-GCM. Gmail sends only a user-reviewed draft to an employer address recorded in `VerifiedApplicationEmail` with human-verified evidence; ordinary job links continue to use external Apply. Uncertain sends stay locked for review rather than being retried automatically. Application drafts and confirmed Gmail message IDs are stored in PostgreSQL.

Local Google Cloud setup:

1. In [Google Cloud Console](https://console.cloud.google.com/), create/select a project and enable the **Gmail API** under **APIs & Services → Library**. Configure **Google Auth Platform → Branding/Audience/Data Access** (OAuth consent). For local testing, use **External → Testing**, add your Google account as a test user, and declare `openid`, `email`, `profile`, and `https://www.googleapis.com/auth/gmail.send`. Public use of Gmail scopes may require Google's OAuth verification. No paid billing activation is required for this local OAuth/Gmail API setup; Google quotas still apply.
2. Under **Clients**, create an **OAuth client ID → Web application**. Add these exact **Authorized redirect URIs**:
   - `http://localhost:4000/api/v1/auth/google/callback`
   - `http://localhost:4000/api/v1/gmail/callback`
   For production, use the corresponding HTTPS API origin and keep client/API on the same site for cookie authentication.
3. Set these server-only values in ignored `server/.env` (never in the client or `.env.example`):

   ```text
   GOOGLE_OAUTH_CLIENT_ID=<web-client-id>
   GOOGLE_OAUTH_CLIENT_SECRET=<web-client-secret>
   GOOGLE_OAUTH_REDIRECT_URI=http://localhost:4000/api/v1/auth/google/callback
   GOOGLE_GMAIL_REDIRECT_URI=http://localhost:4000/api/v1/gmail/callback
   OAUTH_TOKEN_ENCRYPTION_KEY=<base64-encoded-32-byte-key>
   RESUME_AI_PROVIDER=gemini
   GEMINI_MODEL=gemini-3.5-flash-lite
   AI_APPLICATION_DAILY_REQUEST_LIMIT=5
   ```

   Generate the encryption key with `openssl rand -base64 32`. Keep it stable: changing it makes stored Gmail tokens unreadable and users must reconnect. Restart the API and worker after configuration.
4. Apply the additive `20261206210000_google_oauth_email_applications` migration, then regenerate Prisma Client. Do not use `prisma db push` or reset an existing database. Existing jobs have no verified employer email by default. A trusted operator must verify the address against an employer-controlled posting and record the address, evidence URL, verification time and verifier in `VerifiedApplicationEmail` before RoleScout enables email drafting for that job. Users cannot self-assert recipient addresses through the API.

`GET /api/v1/auth/google/start` begins sign-in. Signed-in users can link Google in Settings and separately connect or disconnect Gmail. A Google-created account must set a password before unlinking Google. Job details provide editable email/cover-letter drafts and resume selection only when a verified recipient exists; the final send requires an explicit recipient confirmation. Live Google OAuth, Gmail send and Gemini application drafting need configured credentials and have not been exercised in this implementation; automated external requests are mocked.
