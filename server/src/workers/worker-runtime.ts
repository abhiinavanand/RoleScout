import { Worker, type Job } from "bullmq";
import { env } from "../config/env.js";
import { QUEUE_NAMES } from "../queues/queue-names.js";
import { createBullRedisConnection, jobDiscoveryQueue } from "../queues/queue-config.js";
import { processResumeJob } from "../processors/resume-processor.js";
import { processJobDiscovery } from "../processors/job-discovery-processor.js";
import { prisma } from "../config/database.js";
import { ResumeRepository } from "../repositories/resume-repository.js";
import { incrementMetric, observeDuration } from "../observability/metrics.js";
import { recoverPendingSearches } from "../services/resume-discovery-recovery.js";
import { DiscoveryScheduleService } from "../services/discovery-schedule-service.js";
import { NotificationService } from "../services/notification-service.js";
import { isDiscoveryEnabled } from "../services/discovery-control.js";

function recordQueueDuration(job: Job | undefined, jobType: string): void {
  if (job?.processedOn && job.finishedOn) {
    observeDuration("rolescout_queue_job_duration_seconds", job.finishedOn - job.processedOn, { job_type: jobType });
  }
}

function isFinalAttempt(job: Job): boolean {
  return job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
}

function isPermanentFailure(error: Error): boolean {
  return error.name === "UnrecoverableError";
}

export function createWorkers() {
  const resumeWorker = new Worker(QUEUE_NAMES.RESUME_PROCESSING, processResumeJob, {
    connection: createBullRedisConnection(),
    concurrency: env.WORKER_CONCURRENCY,
  });
  const discoveryWorker = new Worker(QUEUE_NAMES.JOB_DISCOVERY, processJobDiscovery, {
    connection: createBullRedisConnection(),
    concurrency: env.WORKER_CONCURRENCY,
    autorun: false,
  });
  let discoveryStarted = false;
  let discoveryPaused = false;
  let controlCheckRunning = false;
  let closing = false;
  const syncDiscoveryPolicy = async () => {
    if (controlCheckRunning || closing) return;
    controlCheckRunning = true;
    try {
      const enabled = await isDiscoveryEnabled();
      if (closing) return;
      if (enabled && !discoveryStarted) {
        discoveryStarted = true;
        void discoveryWorker.run().catch((error: unknown) => {
          console.error(JSON.stringify({ event: "discovery_worker_failed", reason: error instanceof Error ? error.name : "unknown_error" }));
        });
      } else if (!enabled && discoveryStarted && !discoveryPaused) {
        await discoveryWorker.pause(true);
        discoveryPaused = true;
      } else if (enabled && discoveryPaused) {
        discoveryWorker.resume();
        discoveryPaused = false;
      }
    } catch (error) {
      console.error(JSON.stringify({ event: "discovery_control_sync_failed", reason: error instanceof Error ? error.name : "unknown_error" }));
    } finally {
      controlCheckRunning = false;
    }
  };
  const controlTimer = setInterval(() => void syncDiscoveryPolicy(), 5_000);
  void syncDiscoveryPolicy();
  discoveryWorker.on("error", (error) => {
    console.error(JSON.stringify({ event: "discovery_worker_error", reason: error.name }));
  });
  let recoveryRunning = false;
  const schedules = new DiscoveryScheduleService();
  const notifications = new NotificationService();
  let notificationCheckRunning = false;
  const reconcileNotifications = async () => {
    if (notificationCheckRunning) return;
    notificationCheckRunning = true;
    try { await notifications.reconcile(); }
    catch (error) { console.error(JSON.stringify({ event: "notification_reconcile_failed", reason: error instanceof Error ? error.name : "unknown_error" })); }
    finally { notificationCheckRunning = false; }
  };
  const notificationTimer = setInterval(() => void reconcileNotifications(), 300_000);
  void reconcileNotifications();
  const runRecovery = async () => {
    if (recoveryRunning || !await isDiscoveryEnabled()) return;
    recoveryRunning = true;
    try {
      if (!(await jobDiscoveryQueue.isPaused())) await recoverPendingSearches();
      await schedules.tick();
    } catch (error) {
      console.error(JSON.stringify({ event: "search_recovery_failed", reason: error instanceof Error ? error.name : "unknown_error" }));
    } finally {
      recoveryRunning = false;
    }
  };
  const recoveryTimer = setInterval(() => void runRecovery(), 60_000);
  void runRecovery();

  resumeWorker.on("failed", async (job, error) => {
    recordQueueDuration(job, "resume_processing");
    incrementMetric("rolescout_queue_jobs_failed_total", { job_type: "resume_processing" });
    console.error(JSON.stringify({ event: "queue_job_failed", queue: QUEUE_NAMES.RESUME_PROCESSING, jobId: job?.id, attempt: job?.attemptsMade }));
    if (job && (isFinalAttempt(job) || isPermanentFailure(error)) && typeof job.data.resumeId === "string") {
      await new ResumeRepository(prisma).markFailed(job.data.resumeId, "RESUME_PROCESSING_FAILED");
    }
  });
  discoveryWorker.on("failed", async (job) => {
    recordQueueDuration(job, "job_discovery");
    incrementMetric("rolescout_queue_jobs_failed_total", { job_type: "job_discovery" });
    console.error(JSON.stringify({ event: "queue_job_failed", queue: QUEUE_NAMES.JOB_DISCOVERY, jobId: job?.id, attempt: job?.attemptsMade }));
  });
  resumeWorker.on("completed", (job) => {
    recordQueueDuration(job, "resume_processing");
    incrementMetric("rolescout_queue_jobs_processed_total", { job_type: "resume_processing" });
    console.info(JSON.stringify({ event: "queue_job_completed", queue: QUEUE_NAMES.RESUME_PROCESSING, jobId: job.id }));
  });
  discoveryWorker.on("completed", (job) => {
    recordQueueDuration(job, "job_discovery");
    incrementMetric("rolescout_queue_jobs_processed_total", { job_type: "job_discovery" });
    console.info(JSON.stringify({ event: "queue_job_completed", queue: QUEUE_NAMES.JOB_DISCOVERY, jobId: job.id }));
  });
  return { resumeWorker, discoveryWorker, recoveryTimer, notificationTimer, controlTimer, stopControl: () => { closing = true; } };
}

export async function closeWorkers(workers: ReturnType<typeof createWorkers>): Promise<void> {
  clearInterval(workers.recoveryTimer);
  clearInterval(workers.notificationTimer);
  workers.stopControl();
  clearInterval(workers.controlTimer);
  await Promise.all([workers.resumeWorker.close(), workers.discoveryWorker.close()]);
}
