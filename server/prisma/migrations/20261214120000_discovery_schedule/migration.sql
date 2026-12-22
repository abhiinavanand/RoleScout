CREATE TABLE "DiscoverySchedule" (
  "userId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "paused" BOOLEAN NOT NULL DEFAULT false,
  "cadence" TEXT NOT NULL DEFAULT 'weekly',
  "preferences" JSONB NOT NULL,
  "nextRunAt" TIMESTAMP(3),
  "lastRunAt" TIMESTAMP(3),
  "lastStatus" TEXT,
  "lastSearchIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "attemptId" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "revision" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DiscoverySchedule_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "DiscoverySchedule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "DiscoverySchedule_enabled_paused_nextRunAt_idx" ON "DiscoverySchedule"("enabled", "paused", "nextRunAt");

CREATE TABLE "JobView" (
  "userId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "JobView_pkey" PRIMARY KEY ("userId", "jobId"),
  CONSTRAINT "JobView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "JobView_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
