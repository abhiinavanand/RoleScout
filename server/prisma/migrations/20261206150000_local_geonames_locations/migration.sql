CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE "User" ADD COLUMN "defaultCountryCode" VARCHAR(2);

CREATE TABLE "GeoLocation" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "geonameId" INTEGER,
  "kind" VARCHAR(16) NOT NULL,
  "name" TEXT NOT NULL,
  "asciiName" TEXT,
  "alternateNames" TEXT NOT NULL DEFAULT '',
  "searchText" TEXT NOT NULL,
  "countryCode" VARCHAR(2) NOT NULL,
  "admin1Code" TEXT,
  "admin2Code" TEXT,
  "population" BIGINT NOT NULL DEFAULT 0,
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "source" TEXT NOT NULL DEFAULT 'cities500'
);

CREATE UNIQUE INDEX "GeoLocation_geonameId_key" ON "GeoLocation"("geonameId");
CREATE INDEX "GeoLocation_countryCode_kind_population_idx" ON "GeoLocation"("countryCode", "kind", "population");
CREATE INDEX "GeoLocation_countryCode_admin1Code_idx" ON "GeoLocation"("countryCode", "admin1Code");
CREATE INDEX "GeoLocation_searchText_trgm_idx" ON "GeoLocation" USING GIN ("searchText" gin_trgm_ops);
CREATE INDEX "GeoLocation_name_trgm_idx" ON "GeoLocation" USING GIN ("name" gin_trgm_ops);
