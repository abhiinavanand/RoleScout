import { prisma } from "../config/database.js";
import type { JobSearchParams } from "../types/jobs.js";
import { AppError } from "../utils/errors.js";
import { normalizeLocationAlias } from "./location-search-service.js";

export async function resolveSearchLocation(userId: string, input: JobSearchParams): Promise<JobSearchParams> {
  if (input.locationKind === "worldwide" || /^worldwide$/i.test(input.location)) {
    return { ...input, location: "", locationKind: "worldwide", locationCountryCode: undefined };
  }
  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { defaultCountryCode: true, profile: { select: { location: true, preferences: true } } },
  });
  if (!account) throw new AppError(404, "USER_NOT_FOUND", "Account not found.");
  const preferences = account.profile?.preferences;
  const preferredLocations = preferences && typeof preferences === "object" && !Array.isArray(preferences)
    ? preferences.locations : undefined;
  const preferred = Array.isArray(preferredLocations)
    ? preferredLocations.find((value): value is string => typeof value === "string" && Boolean(value.trim())) : undefined;
  const fallbackCountry = account.defaultCountryCode
    ? await prisma.geoLocation.findUnique({ where: { key: `country:${account.defaultCountryCode}` } }) : null;
  const location = normalizeLocationAlias(input.location || preferred || account.profile?.location || fallbackCountry?.name || "");
  if (!location) throw new AppError(400, "LOCATION_REQUIRED", "Choose a location or Worldwide before searching.");
  if (/^worldwide$/i.test(location)) return { ...input, location: "", locationKind: "worldwide", locationCountryCode: undefined };
  const parts = location.split(",").map((part) => part.trim());
  const country = await prisma.geoLocation.findFirst({
    where: { kind: "country", name: { equals: parts.at(-1) || location, mode: "insensitive" } },
  });
  const city = country && parts.length === 1 ? null : await prisma.geoLocation.findFirst({
    where: { kind: "city", name: { equals: parts[0], mode: "insensitive" },
      ...(input.locationCountryCode || country?.countryCode || account.defaultCountryCode ? { countryCode: input.locationCountryCode ?? country?.countryCode ?? account.defaultCountryCode ?? "" } : {}) },
    orderBy: { population: "desc" },
  });
  const countryCode = input.locationCountryCode ?? country?.countryCode ?? city?.countryCode;
  return {
    ...input,
    location,
    locationKind: !input.locationKind || input.locationKind === "custom"
      ? (city ? "city" : country && parts.length === 1 ? "country" : "custom") : input.locationKind,
    ...(countryCode ? { locationCountryCode: countryCode } : {}),
  };
}
