# Search lifecycle decision (2026-12-13)

Two independent, fresh-context Elephant-Goldfish reviews examined cancellation and Discover persistence. The implementation keeps the existing `JobSearch` record and BullMQ queue; no new coordinator or state service was added.

- `CANCELLED` is terminal. An owner-scoped conditional update clears attempt ownership and lease in one transaction. Existing result links stay intact. Publication, completion, failure and claim renewal already require the current attempt, so late worker writes fail after cancellation. Workers poll claim renewal every three seconds to abort provider requests promptly. A request already sent to a provider cannot be unbilled.
- Queue recovery lists only `PENDING`; cancelled jobs still in BullMQ exit before provider execution. Cancelling all snapshots the user's active IDs and applies the same per-search transition, preserving each provider-execution summary.
- A manual POST carries a UUID idempotency key; the search ID includes user, criteria and key. Repeated submissions of the same accepted request reuse the durable search and deterministic BullMQ job ID. A new explicit search gets a new key. Profile searches derive a new deterministic revision after a cancelled or failed plan.
- The Discover URL remains the source for filters, page, source and selected job. Account-scoped session storage restores the most recent URL on a bare `/jobs` visit, and retains an accepted POST ID after navigation. The global header polls owned search history for background progress and completion.

Limits: browser cancellation is cooperative for in-flight external requests; elapsed time is observed status age, not a percentage. The development worker remains stopped until the old paid-provider searches are addressed. The migration was applied only to an isolated test database.
