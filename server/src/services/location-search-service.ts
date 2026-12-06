import { Prisma } from "@prisma/client";
import { prisma } from "../config/database.js";

export type LocationResult = {
  id: number;
  name: string;
  region: string | null;
  country: string;
  countryCode: string;
  regionCode: string | null;
  kind: "city" | "region" | "country";
  canonicalName: string;
};

type LocationRow = {
  id: number;
  name: string;
  kind: "city" | "region" | "country";
  countryCode: string;
  admin1Code: string | null;
  countryName: string;
};

export function normalizeLocationAlias(value: string): string {
  return value.trim().replace(/\b(?:bangalore|banglore)\b/gi, "Bengaluru");
}

function searchPattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

async function searchDatabaseLocations(query: string, preferredCountry: string | null): Promise<LocationRow[]> {
  const text = normalizeLocationAlias(query).slice(0, 100);
  const pattern = searchPattern(text);
  return prisma.$queryRaw<LocationRow[]>`
    SELECT COALESCE(place."geonameId", -ABS(hashtext(place."key"))) AS id,
      place."name", place."kind", place."countryCode", place."admin1Code",
      country."name" AS "countryName"
    FROM "GeoLocation" AS place
    JOIN "GeoLocation" AS country ON country."key" = 'country:' || place."countryCode"
    WHERE lower(place."name") LIKE lower(${pattern + "%"})
       ${text.length >= 3 ? Prisma.sql`OR place."searchText" ILIKE ${"%" + pattern + "%"} OR place."name" % ${text}` : Prisma.empty}
    ORDER BY
      CASE WHEN (place."kind" <> 'region' AND lower(place."name") = lower(${text}))
             OR (place."kind" = 'country' AND lower(place."countryCode") = lower(${text})) THEN 0 ELSE 1 END,
      CASE WHEN place."countryCode" = ${preferredCountry ?? ""} THEN 0 ELSE 1 END,
      CASE WHEN lower(place."name") LIKE lower(${pattern + "%"}) THEN 0 ELSE 1 END,
      CASE place."kind" WHEN 'city' THEN 0 WHEN 'country' THEN 1 ELSE 2 END,
      place."population" DESC
    LIMIT 20
  `;
}

async function defaultCountryForUser(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { defaultCountryCode: true } });
  return user?.defaultCountryCode ?? null;
}

export class LocationSearchService {
  constructor(
    private readonly lookup: (query: string, preferredCountry: string | null) => Promise<LocationRow[]> = searchDatabaseLocations,
    private readonly userCountry: (userId: string) => Promise<string | null> = defaultCountryForUser,
  ) {}

  async search(query: string, userId?: string): Promise<{ locations: LocationResult[]; configured: boolean }> {
    const country = userId ? await this.userCountry(userId) : null;
    const rows = await this.lookup(query, country);
    return { configured: true, locations: rows.map((row) => {
      const region = row.kind === "region" ? row.name : null;
      const canonicalName = row.kind === "country" ? row.name
        : row.kind === "region" ? `${row.countryCode}-${row.name}, ${row.countryName}`
          : `${row.name}, ${row.countryName}`;
      return {
        id: row.id, name: row.name, region, country: row.countryName,
        countryCode: row.countryCode, regionCode: row.admin1Code, kind: row.kind,
        canonicalName,
      };
    }) };
  }
}
