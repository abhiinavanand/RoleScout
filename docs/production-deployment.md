# Production release preparation

This is a single-host Compose template, not a deployed or verified production environment. The development Compose file is not a production database configuration. Hosting, costs, migrations and deployment require approval.

After CI passes on a push to `main`, the release workflow publishes API and web images to GHCR using the tested commit SHA as the tag. The workflow logs the resulting image digests. Use those digests for an immutable deployment and verify package access on the target host. GitHub Actions publishes artifacts only and does not start services or enable providers.

The Compose commands below build locally. For a registry-based release, configure the API and worker services to use the same API image digest and the web service to use the web image digest. Run migrations from the matching reviewed build tooling in a controlled release job, since the runtime image omits Prisma CLI. Preserve the private environment file and storage configuration.

## Prerequisites

- Provision private PostgreSQL and Redis with authenticated, encrypted connections, least-privilege access and tested off-host backups. Redis must support persistent BullMQ state without eviction. Isolate staging from production.
- Put API and worker on the same host and mount the private `resume-storage` volume. Files are written with mode 0600. Verify the container's `node` user can write the mounted volume. Back it up and restore it alongside database records. Multi-host deployments require a shared filesystem or a separately implemented storage provider.
- Supply a private environment file outside the repository through `ROLESCOUT_ENV_FILE`. Set `DATABASE_URL`, `REDIS_URL`, a generated `AUTH_SECRET` of at least 32 characters, and the exact HTTPS `CLIENT_URL`. Store secrets in a secret manager and restrict file access. Never print resolved Compose configuration.
- For Google integration, configure the web client and exact HTTPS `GOOGLE_OAUTH_REDIRECT_URI` and `GOOGLE_GMAIL_REDIRECT_URI` under `/api/v1/auth/google/callback` and `/api/v1/gmail/callback`. Set client credentials and a canonical base64-encoded 32-byte `OAUTH_TOKEN_ENCRYPTION_KEY`. Store encryption keys securely and test recovery. Existing ciphertext requires the original key; plan re-encryption or reconnection before rotation. Changing the signing secret invalidates sessions.
- The template forces discovery and AI execution off. Enable only after separate approval, pricing verification, conservative quota configuration and provider-side caps. Database discovery policy must also allow execution. Gmail sends and live OAuth require separate approved verification. Digest delivery remains disabled.
- Terminate TLS at a trusted ingress in front of the loopback-bound web service. Configure the ingress to replace untrusted forwarded headers, set `TRUST_PROXY` to the actual number of trusted hops from API to client, and prevent direct access to the API. The web proxy forwards `https` in this template. Keep ingress access and error logs free of query strings and credentials. Nginx request error logs are disabled in the web template because they can include OAuth query strings. Monitor path-only access status and upstream/API readiness instead.
- Restrict `/api/v1/metrics` to a private monitoring network. The web proxy denies it publicly. Monitor API readiness, worker process and queue age, provider quota exhaustion, errors, notification failures, disk space, backup age and database/Redis health. Metrics are process-local; scrape each replica separately.

## Controlled release

Use a reviewed commit and immutable image identifiers in the hosting system. Verify a database and private storage backup by restoring to an isolated environment before migration. Check the target database explicitly. Commands below are for an approved release only.

```sh
export ROLESCOUT_ENV_FILE=/absolute/path/to/private-production.env
docker compose -f compose.production.example.yml --profile release config --quiet
docker compose -f compose.production.example.yml --profile release build migrate api worker web
docker compose -f compose.production.example.yml --profile release run --rm --no-deps migrate
docker compose -f compose.production.example.yml up -d api worker web
```

The migration service uses the build stage containing Prisma CLI. The runtime API and worker use the same application image. Verify migration status, API readiness through HTTPS, SPA refresh and `/api` routing, authenticated workflows, worker queue consumption with mocked providers, and the discovery pause before opening traffic. Check logs for sensitive values and inspect OAuth callbacks only with approval.

## Rollback and recovery

1. Stop traffic and workers if a release threatens data integrity or spending controls. Set discovery policy to disabled and keep the deployment flag disabled.
2. Revert to the prior reviewed image only if it is compatible with the migrated schema. Prefer a forward fix for additive migrations. Do not automatically reverse migrations.
3. If restoration is needed, obtain approval, restore the verified backup and matching private files into an isolated target, validate integrity and reconcile writes before switching traffic. Never overwrite live data as a routine rollback.
4. Verify readiness, worker shutdown/restart, queue consistency, account isolation and alert delivery. Keep paid integrations disabled until separately authorized.

See the [private beta runbook](private-beta-runbook.md) for health checks, monitoring and release acceptance.

## Open verification

Image builds, TLS ingress, managed service restore, key rotation, worker monitoring and recovery must be exercised on the selected hosting platform. Configuration validation alone does not verify these operational controls.

## Optional SSH deployment

The **Deploy release** workflow is manual and requires a prepared Linux host. Configure GitHub environments `rolescout-staging` and `rolescout-production` with required reviewers and environment secrets `SSH_HOST`, `SSH_USER`, `SSH_PRIVATE_KEY` and `SSH_KNOWN_HOSTS`. Pin the host key obtained through a trusted channel. Configure protections before dispatching. The SSH user needs Docker Compose, Bash, curl, flock and write access to its environment directory. Configure GHCR read access on the host if packages are private.

Provision `/srv/rolescout/staging` and `/srv/rolescout/production` separately. Each needs a private `runtime.env` with its own database, Redis, authentication secret and HTTPS client URL. Configure a TLS reverse proxy to the loopback port 18080 for staging or 8080 for production. Keep databases, private storage and credentials isolated. Install an executable `backup-before-release` hook in each directory that creates and verifies off-host database and storage backups and exits nonzero on failure.

Publish images from successful main CI first. Dispatch the workflow with the full main SHA and target environment. It resolves published images to digests, runs the backup hook and migration, then checks readiness. Paid discovery and AI remain disabled. The migration image contains trusted release tooling and must stay private to authorized operators.

Rollback is not automatic after a schema migration unless the operator explicitly confirms the previous app is schema-compatible via `rollback_compatible`. Otherwise investigate the failed release and use a reviewed forward fix or the documented restore procedure. A first release has no previous application to restore. The host and its backup hook must be verified before using this workflow.
