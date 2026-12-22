# RoleScout MVP architecture zoom-out review

Focused EGM Stage 5 review of `PROJECT_SPEC.md` against the current implementation, with two independent fresh-context reviewers. No live integrations were called.

## Confirmed cross-feature gap

- Manual search creation persisted a `PENDING` row before BullMQ enqueue, but recovery selected only resume/profile searches. If enqueue failed, a manual search could remain pending. The recovery query now includes all pending searches and keeps the existing deterministic queue ID. See `server/src/controllers/job-controller.ts`, `server/src/repositories/job-repository.ts`, and `server/src/services/resume-discovery-recovery.ts`.

## Remaining MVP gaps and risks

- Email draft generation reads the extracted `ResumeAnalysis` rather than the reviewed `CandidateProfile`; a user correction can be absent from, or contradicted by, a generated draft. Review `server/src/services/email-application-service.ts` before enabling real Gmail sending. The selected resume and provenance of edited facts need a clear rule.
- Recommendations score a bounded set of the newest 500 jobs after retrieval. Older relevant jobs can be omitted, and jobs discovered by other accounts can fill the candidate set. See `server/src/repositories/job-repository.ts` and `server/src/modules/recommendations/recommendation-service.ts`.
- Analytics reports `jobsDiscovered: null` even though search-result associations exist. See `server/src/modules/analytics/analytics.service.ts`.
- Match details provide deterministic skill and suitability explanations, but no optional AI narrative explanation. This is a specification gap, not a scoring defect; deterministic scores should remain authoritative.
- Public privacy and terms pages are marked as drafts. Google/Gmail, live providers, and production infrastructure remain unverified. These block a public production launch, not local MVP testing.

## Documentation

- `PROJECT_SPEC.md` had a stale sentence saying processing and failed searches never expose results, conflicting with progressive result persistence. It has been aligned with the implemented contract.

No false compromise detected. Deferred scheduling, embeddings, bulk applications, and career-assistant features remain outside this MVP stabilization scope.
