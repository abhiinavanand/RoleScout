CREATE TABLE "NotificationPreference" (
 "userId" TEXT PRIMARY KEY,
 "newJobs" BOOLEAN NOT NULL DEFAULT true,
 "minScore" INTEGER NOT NULL DEFAULT 75,
 "searchUpdates" BOOLEAN NOT NULL DEFAULT true,
 "applicationReminders" BOOLEAN NOT NULL DEFAULT true,
 "resumeUpdates" BOOLEAN NOT NULL DEFAULT true,
 "digestFrequency" TEXT NOT NULL DEFAULT 'off',
 "revision" INTEGER NOT NULL DEFAULT 0,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "Notification" (
 "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "eventKey" TEXT NOT NULL,
 "category" TEXT NOT NULL, "title" TEXT NOT NULL, "body" TEXT NOT NULL, "destination" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "readAt" TIMESTAMP(3), "dismissedAt" TIMESTAMP(3),
 CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Notification_userId_eventKey_key" ON "Notification"("userId","eventKey");
CREATE INDEX "Notification_userId_dismissedAt_createdAt_idx" ON "Notification"("userId","dismissedAt","createdAt");
INSERT INTO "NotificationPreference" ("userId","updatedAt") SELECT id, CURRENT_TIMESTAMP FROM "User";

CREATE TABLE "DiscoveryRun" (
 "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "searchIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "state" TEXT NOT NULL DEFAULT 'starting',
 CONSTRAINT "DiscoveryRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "DiscoveryRun_userId_startedAt_idx" ON "DiscoveryRun"("userId","startedAt");
CREATE TABLE "NotificationJobDiscovery" (
 "userId" TEXT NOT NULL, "jobId" TEXT NOT NULL, "searchId" TEXT NOT NULL,
 CONSTRAINT "NotificationJobDiscovery_pkey" PRIMARY KEY ("userId","jobId"),
 CONSTRAINT "NotificationJobDiscovery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "NotificationJobDiscovery_userId_searchId_idx" ON "NotificationJobDiscovery"("userId","searchId");
