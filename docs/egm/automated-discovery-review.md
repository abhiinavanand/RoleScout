# Automated discovery scheduling

A focused independent Goldfish review identified a race where saving settings could restore a due timestamp already advanced by a worker. Schedule saves and claims now use a revision check. A concurrent save retries against the latest revision.

PostgreSQL stores opt-in settings, the next due time and the active claim. Workers advance the next due time before preparing searches. Recovery skips missed intervals and marks expired claims interrupted. The existing search reuse and queue recovery paths remain in use. The discovery queue pause is checked before scheduled and manual runs. A manual run is explicit and does not change the next scheduled time.

Searches use the reviewed profile and existing planner. Scheduled searches require a resolved location and a known matching seniority. Each run prepares up to ten searches, with existing provider budgets applied per search. A crash between creating a search and recording its ID can leave a pending search recovered by the existing recovery service without appearing in the schedule summary. Pausing a schedule prevents future runs; already queued searches retain their existing cancellation controls.

The review covered concurrency and recovery decisions. It did not establish live provider behavior.
