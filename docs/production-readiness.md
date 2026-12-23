# Production readiness audit

## Verification and safety

CI provisions disposable PostgreSQL 16 and Redis 7, deploys migrations there, and runs both test suites, lint, builds, Prisma and OpenAPI validation, and image builds with a Prisma smoke check. Integration tests reject mismatched or nonlocal database URLs and require a `rolescout_verify_` database name. Hosted CI on the last pushed commit failed because `DATABASE_URL` was missing. The local workflow fix awaits an approved push and hosted verification.

Discovery defaults to disabled. It requires both `DISCOVERY_ENABLED=true` and an enabled `DiscoveryPolicy` row with ID `global`. Missing policy or unavailable PostgreSQL denies execution. Operators can disable the row to stop new requests across processes; workers also check during active processing. Disabling cannot undo a request already sent. Keep both switches off until approved. The additive provider-usage migration is not applied to the development database.

## Spending controls

- Per-search request budgets include retries and pagination. PostgreSQL atomically reserves global and account daily request counts and estimated USD amounts, using UTC dates. Reservations are retained on failures, timeouts and cancellations because billing may already have occurred.
- Configure `JOB_PROVIDER_DAILY_REQUEST_LIMIT`, `JOB_PROVIDER_ACCOUNT_DAILY_REQUEST_LIMIT`, `JOB_PROVIDER_DAILY_BUDGET_USD` and `JOB_PROVIDER_ACCOUNT_DAILY_BUDGET_USD`. Paid USD limits default to zero. Configure conservative `SERPAPI_ESTIMATED_REQUEST_USD` and `ADZUNA_ESTIMATED_REQUEST_USD` before enabling those sources. Apify reserves `APIFY_MAX_CHARGE_USD` per Actor start, subject to `APIFY_DAILY_BUDGET_USD` and `APIFY_ACCOUNT_DAILY_BUDGET_USD`. Polling counts as requests. Public company-board requests have no configured monetary charge.
- Estimates are operator inputs, not actual invoices or guaranteed provider ceilings. Verify pricing, provider-side caps and billing alerts before enabling paid sources. AI daily limits are Redis request counters, not durable monetary or token ceilings. Redis loss can reset them. Keep AI disabled until separate budget approval and provider-side limits are in place.
- Scheduled discovery is opt-in and bounded by existing fan-out limits. The same quotas apply to manual, resume-driven and scheduled work. Platform digest delivery is disabled. Gmail sending requires explicit confirmation, verified recipients and a database claim.

## Security and release blockers

The fresh lockfile audit reported 0 critical, 4 high Prisma CLI-chain and 2 moderate BullMQ/cron-parser-chain findings. The runtime image removes the optional Prisma CLI and its config dependencies after installation. The release image retains the CLI for trusted migrations. CI smoke checks exercise the generated client, SQL, PDF/DOCX imports and Redis queues. The Alpine image itself still needs hosted verification.

The high findings remain in build/release tooling. Prisma's suggested fix is a major prerelease upgrade. The moderate findings include cron parsing and semver range parsing. RoleScout schedules use fixed intervals rather than user-supplied cron expressions, and the JWT library's semver checks use fixed ranges. Keep Redis private and review upstream fixes before release. No owner risk acceptance has been recorded.

Production uses shared Redis rate limits and validates browser origins on mutations. OAuth callback query strings are excluded from application and Nginx access logs. Configure upstream ingress logs likewise. Restrict API metrics to the private network. Configure TLS, exact OAuth callbacks, trusted proxy hops, persistent private resume storage, database/Redis backups, secrets and key rotation. Verify restoration, monitoring, alerts, rollback, image builds and graceful shutdown on the selected platform.

No live provider, email, deployment or production-scale verification is included. See [ROADMAP.md](../ROADMAP.md) for approval gates and current acceptance status.
