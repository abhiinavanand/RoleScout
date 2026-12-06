CREATE TYPE "EmailDraftStatus" AS ENUM ('DRAFT', 'SENDING', 'SENT', 'UNKNOWN');

CREATE TABLE "GoogleIdentity" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "googleSubject" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "createdUser" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GoogleIdentity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GoogleIdentity_userId_key" ON "GoogleIdentity"("userId");
CREATE UNIQUE INDEX "GoogleIdentity_googleSubject_key" ON "GoogleIdentity"("googleSubject");
ALTER TABLE "GoogleIdentity" ADD CONSTRAINT "GoogleIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "GmailConnection" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "googleSubject" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "encryptedAccessToken" TEXT NOT NULL,
  "encryptedRefreshToken" TEXT NOT NULL,
  "accessExpiresAt" TIMESTAMP(3) NOT NULL,
  "scopes" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GmailConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GmailConnection_userId_key" ON "GmailConnection"("userId");
ALTER TABLE "GmailConnection" ADD CONSTRAINT "GmailConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VerifiedApplicationEmail" (
  "jobId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "evidenceUrl" TEXT NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL,
  "verifiedBy" TEXT NOT NULL,
  CONSTRAINT "VerifiedApplicationEmail_pkey" PRIMARY KEY ("jobId")
);
ALTER TABLE "VerifiedApplicationEmail" ADD CONSTRAINT "VerifiedApplicationEmail_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "EmailApplicationDraft" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "resumeId" TEXT,
  "recipientEmail" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "emailBody" TEXT NOT NULL,
  "coverLetter" TEXT NOT NULL,
  "status" "EmailDraftStatus" NOT NULL DEFAULT 'DRAFT',
  "sendAttemptId" TEXT,
  "sendClaimedAt" TIMESTAMP(3),
  "gmailMessageId" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EmailApplicationDraft_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EmailApplicationDraft_userId_jobId_key" ON "EmailApplicationDraft"("userId", "jobId");
CREATE UNIQUE INDEX "EmailApplicationDraft_sendAttemptId_key" ON "EmailApplicationDraft"("sendAttemptId");
CREATE UNIQUE INDEX "EmailApplicationDraft_gmailMessageId_key" ON "EmailApplicationDraft"("gmailMessageId");
CREATE INDEX "EmailApplicationDraft_userId_status_idx" ON "EmailApplicationDraft"("userId", "status");
ALTER TABLE "EmailApplicationDraft" ADD CONSTRAINT "EmailApplicationDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailApplicationDraft" ADD CONSTRAINT "EmailApplicationDraft_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailApplicationDraft" ADD CONSTRAINT "EmailApplicationDraft_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "Resume"("id") ON DELETE SET NULL ON UPDATE CASCADE;
