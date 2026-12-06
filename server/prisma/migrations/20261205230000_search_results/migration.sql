CREATE TABLE "JobSearchResult" (
  "searchId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  CONSTRAINT "JobSearchResult_pkey" PRIMARY KEY ("searchId", "jobId")
);
CREATE UNIQUE INDEX "JobSearchResult_searchId_position_key" ON "JobSearchResult"("searchId", "position");
CREATE INDEX "JobSearchResult_jobId_idx" ON "JobSearchResult"("jobId");
ALTER TABLE "JobSearchResult" ADD CONSTRAINT "JobSearchResult_searchId_fkey" FOREIGN KEY ("searchId") REFERENCES "JobSearch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JobSearchResult" ADD CONSTRAINT "JobSearchResult_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
