import type { Job } from "bullmq";
import { JobRepository } from "../repositories/job-repository.js";
import { prisma } from "../config/database.js";
import { createJobProviderRegistry } from "../providers/job-search/provider-registry.js";
import { JobSearchService } from "../services/job-search-service.js";
import { jobDiscoveryPayloadSchema, type JobDiscoveryPayload } from "../jobs/job-payloads.js";
import { UnrecoverableError } from "bullmq";
import { AppError } from "../utils/errors.js";
import { ProviderSearchError } from "../providers/job-search/job-search-orchestrator.js";
import { incrementMetric } from "../observability/metrics.js";
import { requireDiscoveryEnabled } from "../services/discovery-control.js";

export async function processJobDiscovery(job: Job<JobDiscoveryPayload>): Promise<void> {
  await requireDiscoveryEnabled();
  const payload = jobDiscoveryPayloadSchema.parse(job.data);
  incrementMetric("rolescout_job_search_attempts_total", { job_type: "job_discovery" });
  console.info(JSON.stringify({ event: "job_search_started", searchId: payload.searchId, queueWaitMs: job.processedOn ? job.processedOn - job.timestamp : null }));
  try {
    const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    await new JobSearchService(new JobRepository(prisma), createJobProviderRegistry().provider).process(payload.searchId, finalAttempt);
  } catch (error) {
    incrementMetric("rolescout_job_search_failures_total", { job_type: "job_discovery" });
    if ((error instanceof AppError && [400, 401, 403, 404].includes(error.statusCode)) ||
      (error instanceof ProviderSearchError && error.nonRetryable)) {
      throw new UnrecoverableError(error.message);
    }
    throw error;
  }
}
