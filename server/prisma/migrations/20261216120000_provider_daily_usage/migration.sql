CREATE TABLE "ProviderDailyUsage" (
  "day" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "requests" BIGINT NOT NULL DEFAULT 0,
  "reservedMicrousd" BIGINT NOT NULL DEFAULT 0,
  "totalReservedMicrousd" BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT "ProviderDailyUsage_pkey" PRIMARY KEY ("day", "scope", "subject")
);

CREATE TABLE "DiscoveryPolicy" (
  "id" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DiscoveryPolicy_pkey" PRIMARY KEY ("id")
);
