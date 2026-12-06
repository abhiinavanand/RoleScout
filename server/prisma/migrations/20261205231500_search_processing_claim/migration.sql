ALTER TABLE "JobSearch"
  ADD COLUMN "processingAttemptId" TEXT,
  ADD COLUMN "processingLeaseExpiresAt" TIMESTAMP(3);
