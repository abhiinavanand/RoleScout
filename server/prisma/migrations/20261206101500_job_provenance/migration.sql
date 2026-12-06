CREATE TABLE "JobProvenance" (
  "jobId" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "jobUrl" TEXT NOT NULL,
  CONSTRAINT "JobProvenance_pkey" PRIMARY KEY ("jobId", "source", "externalId"),
  CONSTRAINT "JobProvenance_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "JobProvenance_source_externalId_idx" ON "JobProvenance"("source", "externalId");
