# RoleScout engineering roadmap

Baseline 23 December 2026. This is the authoritative prioritized backlog for the private beta. Update it and `IMPLEMENTATION_PROGRESS.md` after each verified milestone. Historical evidence is not fresh verification.

## Current state

- Repository `abhiinavanand/RoleScout`, local branch `main`, HEAD and remote main `1efc4ef`. The working tree is dirty. Preserve all changes and inspect the diff before editing.
- Latest remote [CI run](https://github.com/abhiinavanand/RoleScout/actions/runs/51182152039) failed at Prisma validation because `DATABASE_URL` was missing. Its backend run passed 205 tests and skipped 35 integration tests.
- Local uncommitted CI changes add isolated PostgreSQL/Redis, migrations, frontend tests, image builds and smoke checks, and test endpoint guards. Previous local verification reported 243 backend and 24 frontend tests, lint, builds, Prisma, OpenAPI and diff checks passing. Docker builds and hosted CI were not verified.
- Interrupted local work also changes the dependency lockfile and adds partial provider quota and discovery-control code and an additive migration. These changes are unreviewed and unverified. Do not treat M4 or M5 as complete or apply the migration to development.
- Historical development verification reported 21 migrations applied, a verified backup, one queued search preserved, discovery paused, AI/providers disabled in running processes and digest delivery disabled. Current process and database state were not rechecked for this baseline. Never resume discovery to test.

| Milestone | Status |
| --- | --- |
| M1 Core MVP and search consistency | Historically verified |
| M2 Scheduling, notifications and UX | Historically verified |
| M3 Production CI hardening | Hosted CI passed on a9c1588 |
| M4 Durable provider spending controls | Locally verified, live pricing and policy approval pending |
| M5 Dependency and application security | Locally reviewed, residual tooling/dependency risks documented |
| M6 Production infrastructure and release preparation | Docker builds and runtime smoke passed, hosting verification pending |
| M7 Controlled live integration validation | Approval required |
| M8 Staging and production deployment | Approval and hosting required |
| M9 Private beta and release closure | Pending |

## Operating rules

Read `AGENTS.md`, `PROJECT_SPEC.md`, `IMPLEMENTATION_PROGRESS.md` and the [production audit](docs/production-readiness.md). For each milestone, define measurable acceptance criteria, delegate implementation and fresh independent review when agents are available, resolve findings, then run verification. Coordinate file ownership. If agents are unavailable, record that and perform separate review and verification passes.

Use mocked providers and disposable PostgreSQL/Redis only. Keep discovery paused and paid providers disabled. Require explicit approval for live paid requests, real emails, existing database migrations, destructive changes, production secrets, deployment, commits/pushes or merges into main. Continue independent work when a gate is blocked. Do not force-push or discard user changes.

## M3 Production CI hardening

- [x] Reconcile local CI changes with the failed remote run and identify the missing environment variable.
- [ ] Verify isolated migrations, all server/client tests, lint, builds, Prisma, OpenAPI, Docker image builds and smoke checks on the reviewed commit.
- [ ] Confirm tests reject nonlocal or mismatched database connections.
- [ ] Obtain approval to publish the reviewed changes and confirm green hosted CI on that exact commit.

Exit requires green hosted CI or a documented blocker. Local checks alone do not close M3.

## M4 Durable provider spending controls

- [x] Audit outbound boundaries, retries, pagination, per-search limits, Actor caps, schedule fan-out and AI counters.
- [x] Enforce default-deny discovery at execution and billable boundaries, across API and worker restarts. Fail closed when policy/accounting cannot be verified.
- [x] Atomically reserve global and account quotas across manual, resume-driven and scheduled searches. Distinguish HTTP requests, Actor starts and estimated spend.
- [x] Define UTC boundaries, bounded fan-out, conservative reservation of uncertain attempts, and behavior on timeout, cancellation, retry and policy changes. Provider caps do not prove actual billing.
- [x] Expose account-scoped usage, remaining quota and blocking reasons; keep global controls privileged.
- [x] Test contention, restart, missing policy, opt-out, isolation, quota exhaustion and stale attempts in disposable services.
- [ ] Document provider-side caps and alerts and require verified pricing before enabling paid sources.

Exit requires no paid request while disabled or exhausted, with atomic concurrency evidence and durable accounting. Next action is to review the interrupted quota and kill-switch changes against these criteria before further implementation.

## M5 Dependency and application security

- [x] Run fresh production and development dependency audits. Assess runtime exposure and prioritize critical/high findings without blindly forcing major upgrades.
- [ ] Verify compatible updates with clean install, builds and regression tests. Record remaining advisories and obtain owner acceptance for residual risks. Local verification passed, owner acceptance remains open.
- [x] Review session isolation, secure cookies, CSRF, OAuth state/PKCE/nonce, token encryption and rotation, upload limits/storage, recipient verification, duplicate-send protection and log redaction.
- [x] Verify multi-replica rate limiting and private metrics access. Scan tracked files for secrets without printing values and document scan limits.

Exit requires no unresolved exploitable critical/high runtime issue without explicit owner acceptance, and passing isolation tests.

## M6 Infrastructure and release preparation

- [ ] Choose hosting for persistent API and separate BullMQ worker, isolated staging, least-privilege PostgreSQL/Redis and tested backups/restores.
- [ ] Provide private shared resume storage, retention/deletion rules and no public file access.
- [ ] Configure TLS, same-site API routing, secure cookies, exact OAuth callbacks and trusted proxies.
- [ ] Document secret management and signing/OAuth key rotation without exposing credentials.
- [ ] Define controlled migration release job, health probes, graceful shutdown, rollback and recovery.
- [ ] Define restricted metrics, alerts for provider usage/errors, queue lag and service readiness.
- [ ] Review draft public policies, privacy handling and deployment security.

Exit requires a reviewed release/rollback checklist and reproducible images. Hosting and restore verification remain open until tested.

## M7 Controlled live integration validation

- [ ] Obtain approval and set explicit budgets, stop conditions and a controlled account for each integration.
- [ ] Verify Gemini on synthetic data, grounded extraction, corrections and fallback.
- [ ] Verify one bounded discovery run and scheduled run with regional filtering, partial results, cancellation, costs and deduplication.
- [ ] Verify Google sign-in, linking and Gmail send-only authorization. Obtain separate recipient/send approval before any real email.
- [ ] Verify notification preferences, digest previews and isolation. Keep delivery disabled.
- [ ] Record actual costs, outcomes and stop conditions, then restore safe paused state.

## M8 Staging and production deployment

- [ ] Obtain hosting, spending and deployment approval.
- [ ] Release reviewed commit to staging with controlled migrations and verified backups.
- [ ] Verify HTTPS, routing, authentication, private storage, workers, recovery, monitoring and rollback.
- [ ] Test onboarding, resume, discovery, matching, saves, tracking, notifications and account isolation using mocks or separately approved integrations.
- [ ] Obtain separate production approval, deploy and smoke-test with paid execution disabled by default.

## M9 Private beta and release closure

- [ ] Invite an approved small cohort and verify consent and deletion.
- [ ] Monitor latency, spend, search quality, match usefulness, errors and notification duplicates.
- [ ] Resolve release blockers and adjust limits from measured evidence.
- [ ] Complete discovered-job analytics semantics if required for beta acceptance.
- [ ] Record owner sign-off, recovery procedures and accepted limitations.

## Deferred backlog

Advanced analytics, persisted/exportable tailored materials, optional digest delivery, career assistant, interview preparation, embeddings and recommendation snapshots remain deferred unless measured need changes release criteria.

## Checkpoint log

### 2026-12-23 — baseline reconciliation

- Branch/commit `main` / `1efc4ef`; remote main matches. Latest hosted CI failed at Prisma validation with missing `DATABASE_URL`.
- Reviewed local changes and production audit. CI changes are uncommitted; quota, kill-switch and dependency changes are partial from an interrupted session. No independent review or fresh tests were completed for them.
- Historical local result 243 backend and 24 frontend tests, lint, build, Prisma, OpenAPI and diff checks passed before the partial changes. Docker daemon and hosted CI verification remain open.
- No live requests, email, migration, deployment or data changes during this reconciliation. Current runtime safety state remains to be checked read-only.
- Next unblocked task is M4 review and verification of the partial quota and kill-switch changes. M5 audit can proceed independently. M3 hosted CI requires permission to publish.

### 2026-12-23 — implementation in progress

- Work moved to local branch `feature/production-readiness` without discarding the working tree.
- M4 implementers added database-backed default-deny discovery policy and atomic daily quota reservations, with account usage visibility. Independent concurrency review is in progress.
- M5 implementer patched Vitest, redacted OAuth query logs and added production origin checks. Clean install, targeted security tests, 24 frontend tests, builds and server lint passed in a disposable copy. The audit still reports four high Prisma CLI-chain and three moderate BullMQ-chain findings. Independent security review is in progress.
- No live requests, development migrations, emails or deployment were authorized or performed. Do not close M4 or M5 until independent review and isolated regression verification finish.

### 2026-12-23 — M4 and M5 review

- M4 adds a database-backed default-deny discovery policy, atomic UTC daily global/account request and estimated USD reservations, Apify start caps, and account usage visibility. Paid sources require configured pricing and budgets. Reservations are not refunded after uncertain outcomes.
- Independent M4 review caught and resolved policy/cancellation and shared-slot races. Disposable PostgreSQL quota tests (3), orchestrator tests (21), UI test (1), builds and lint passed. Discovery-control targeted tests (28) passed. Provider pricing and actual charges remain unverified. AI limits remain Redis request counters.
- M5 independent review caught callback query logging, per-process rate limits and raw error logging. Fixed with path-only Nginx logs, Redis-backed production counters and sanitized logs. A second review caught a disconnect race in successful-login decrements. The fix passed two targeted tests and independent review.
- M5 audit remains 0 critical, 4 high Prisma CLI-chain and 3 moderate BullMQ-chain advisories. Runtime exposure and owner acceptance remain open. Final combined regression and production infrastructure review are pending.

### 2026-12-23 — combined local verification and M6

- Fresh isolated PostgreSQL and Redis: 264 backend and 25 frontend tests passed. All migrations deployed only to the disposable database. Prisma validation/generation, both lint checks, builds, OpenAPI (56 paths) and `git diff --check` passed.
- M6 adds a single-host production Compose template, private shared storage, same-origin API proxy, opt-in migration service and release/rollback checklist. Compose configuration and local Nginx syntax passed. Independent review resolved metrics path case handling, query logging and Docker context exclusions.
- Docker image builds, TLS ingress, backup restore and real host permissions remain unverified. Hosted CI needs an approved push. No live requests, real emails, development migrations or deployments occurred.
- Prisma CLI runtime dependency removal is being tested to reduce M5 exposure. Remaining advisories and approval gates must be recorded before release.

### 2026-12-23 — final local checkpoint

- Branch `feature/production-readiness`, base `1efc4ef`, changes uncommitted. The runtime image now removes the optional Prisma CLI after install and declares dotenv directly. A clean disposable runtime installation passed SQL, PDF/DOCX and Redis queue smoke checks. Independent review passed. CI now repeats the smoke check inside the image.
- Final isolated run passed 264 backend and 25 frontend tests, Prisma validation and all disposable migrations, lint, builds, OpenAPI validation and diff check. Docker daemon was unavailable. Nginx syntax and Compose configuration passed separately.
- Lockfile audit remains 0 critical, 4 high in Prisma build tooling and 3 moderate in BullMQ/semver. Runtime packaging removes the high Prisma chain. Fixed-interval schedules and fixed JWT semver ranges limit exposure to the reported parsing issues. Owner risk acceptance is still required. Pattern scan of tracked and untracked files found no matching secrets; it did not inspect Git history or prove absence of secrets.
- M4 local acceptance and M6 template review passed. M3 hosted CI, M5 residual risk acceptance and M6 host verification remain open. M7–M9 require explicit live, hosting and deployment decisions. Discovery, external AI and delivery remain disabled in the production template. No development data was changed.
- Next unblocked action is owner approval to publish the feature branch for hosted CI and review the documented residual risks. Do not enable providers or deploy.

### Checkpoint template

- Date, branch and commit
- Milestone, status and acceptance criteria
- Implementation and independent review findings
- Actual test pass/fail/skip counts and unavailable checks
- Live verification and safety state
- Remaining limitations, approvals and next unblocked task

## Definition of done

Close M3–M9 only when their exit criteria are met or the owner explicitly accepts a narrowly scoped exception. A blocked approval is not completion. The private beta must have verified workflows, cost controls, monitoring and recovery. Do not expand optional scope indefinitely.

### 2026-12-23 — hosted CI checkpoint

- Published feature branch and opened [draft PR #2](https://github.com/abhiinavanand/RoleScout/pull/2). [CI passed](https://github.com/abhiinavanand/RoleScout/actions/runs/51218872815) at a9c1588, including isolated migrations, tests, builds, Docker images and SQL/PDF/DOCX/Redis runtime smoke.
- Fixed Vitest discovery of compiled integration tests after builds. Updated semver to 7.8.6, reducing audit findings to 4 high Prisma build-tool and 2 moderate BullMQ/cron-parser findings. No critical findings. Residual risk acceptance remains open.
- Native isolated production-mode smoke also passed API, worker and Nginx routing and metrics denial. Docker Desktop was not started because existing containers could start unexpectedly.
- M7 needs bounded provider budgets, a dedicated test account and interactive OAuth consent. M8 needs an identified hosting target, DNS/TLS, private services and secrets. M9 needs an approved beta cohort and monitoring destination. No live calls or deployments were made.
