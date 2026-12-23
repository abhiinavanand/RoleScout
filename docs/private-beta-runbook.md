# Private beta operations

This is an operator checklist. A published image and green CI do not establish a running beta. Record the deployment SHA, image digests, operator, environment, test evidence and outstanding risks before opening access.

## Release gate

1. Follow [production deployment](production-deployment.md). Verify a restorable database and private file backup, migration status, HTTPS and private access to PostgreSQL, Redis and metrics.
2. Keep discovery and AI disabled until provider pricing, daily budgets and an owner-approved test are recorded. Digest delivery stays disabled. Verify the shared discovery policy is disabled and no unexpected queued searches can execute.
3. Run `node scripts/check-release-health.mjs https://YOUR_HOST` from a trusted operator machine. It checks the web health endpoint and API database/Redis readiness, with a five-second timeout per request. Nonzero exit indicates a failed check. For a local proxy, HTTP on localhost is supported.
4. Verify worker liveness, queue age and failed jobs independently. API readiness does not check worker liveness, queue backlog, storage writes or provider availability.
5. Test registration, resume upload and correction, search using mocks or approved bounded providers, matching, save, application tracking and notifications with two isolated accounts. Verify private data does not cross accounts. Confirm backup recovery and rollback on staging.
6. Record owner approval for any residual dependency risks and the beta release. Check public policy drafts and consent language before invitations.

## Monitoring

Configure an external uptime monitor for the two health paths checked above. Scrape each API's `/api/v1/metrics` over the private network. Metrics are process-local and reset on restart. The web proxy blocks public access. Worker counters are process-local and are not exposed by the API; collect structured worker logs and BullMQ queue health through private infrastructure monitoring.

Start with these proposed alert thresholds and tune them against observed traffic.

- Page on repeated readiness failures or missing worker heartbeats. Check PostgreSQL, Redis, disk capacity and deployment logs.
- Alert on increasing oldest waiting job age, failed jobs, repeated notification reconciliation failures and sustained HTTP 5xx rates. Inspect counts and sample durations without recording resume contents, tokens or request query strings.
- Track provider reservations and quota blocks by UTC day. Compare estimates with provider billing dashboards. Stop discovery using the shared policy and deployment flag if costs or outcomes are unexpected.
- Review backup age, restore test results, storage capacity, authentication failures, and user-reported match relevance regularly.

Do not expose metrics or queue dashboards publicly. Do not place credentials or personal data in monitoring labels or logs. Assign an on-call owner and test alert delivery before inviting users.

## Cohort and incident handling

- Invite only an owner-approved small cohort after consent and support contacts are established. Record consent and a verified data deletion/retention procedure. No self-service account deletion was verified for this checkpoint, so confirm an authorized operator process before collecting beta data.
- Collect opt-in feedback on onboarding, search relevance, latency and false matches. Do not share resumes or job application content with monitoring vendors.
- For an incident, pause discovery and paid execution, restrict traffic if needed, preserve privacy-safe evidence and notify the owner. Follow the rollback and recovery procedure in the deployment guide. Never restore over a live database without approval.
- Close beta only after reviewing incident history, cost, reliability, feedback, data requests and outstanding risks. Record the owner's sign-off and remaining limitations in ROADMAP.md.
