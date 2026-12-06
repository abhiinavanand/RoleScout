ALTER TABLE "JobSearch" ADD COLUMN "sourceResumeId" TEXT;
CREATE UNIQUE INDEX "JobSearch_sourceResumeId_key" ON "JobSearch"("sourceResumeId");
