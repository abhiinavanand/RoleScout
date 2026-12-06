import { prisma } from "../config/database.js";
import { enqueueJobDiscovery } from "../jobs/job-discovery-jobs.js";
import { JobRepository } from "../repositories/job-repository.js";

export async function recoverPendingResumeSearches(
  searches: Pick<JobRepository, "listPendingResumeSearches"> = new JobRepository(prisma),
  enqueue: (payload: { searchId: string }) => Promise<unknown> = enqueueJobDiscovery,
): Promise<number> {
  const pending = await searches.listPendingResumeSearches();
  let recovered = 0;
  for (const search of pending) {
    try {
      await enqueue({ searchId: search.id });
      recovered += 1;
    } catch (error) {
      console.error(JSON.stringify({ event: "resume_discovery_recovery_failed", searchId: search.id, reason: error instanceof Error ? error.name : "unknown_error" }));
    }
  }
  return recovered;
}
