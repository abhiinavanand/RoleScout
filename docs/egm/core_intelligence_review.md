# Core intelligence architecture review

Two independent fresh-context EGM reviewers examined the existing profile and recommendation paths. This note records the implemented decision and its limits.

## Effective profile

`CandidateProfile` is the current, user-reviewed source for search planning, deterministic matching, recommendations and application wording. `ResumeAnalysis` remains the extracted snapshot and selected-resume evidence. Email generation previously used the snapshot as its facts; it now uses the current profile while still requiring an analysis. Generated skills are described as profile facts, not as proven contents of a selected attachment. Education claims require stored evidence. User review is still required before sending. No new provenance model or AI agent layer was added.

## Recommendation retrieval

The newest-500 cutoff and global fallback could hide older relevant jobs and mix another account's discovery into a feed. The repository now pages jobs linked to the authenticated user's searches, saved jobs or applications. The service scores bounded batches with the existing deterministic matcher, counts eligible distinct vacancies, and retains only the requested ranked prefix. Ranking still uses score, posted date and ID; duplicate selection follows the prior newest-first retrieval order. This gives exact ranking within the user's current inventory without loading the full job table into memory. It evaluates all eligible user jobs per request; a persisted score cache should be considered only if measured latency later warrants it. Concurrently arriving results can reorder a later page, as they could before; a durable pagination snapshot would be a separate contract change.

The current schema indexes `JobSearch.userId`, `JobSearchResult.jobId`, and the saved/application relations. A read-only `EXPLAIN ANALYZE` on the development inventory reported 1.253 ms execution for a 100-row user-scoped query; the corresponding Prisma batch took 12.4 ms end to end. These measurements are local and do not establish production scale performance.

No new dependency, migration, UI flow or paid provider request was introduced. Ponytail review found the batch query and top-prefix ranking to be the smallest complete change for exact scores under current contracts. Unslop was not used because no UI defect was involved.
