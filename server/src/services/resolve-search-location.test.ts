import { beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  geoLocation: { findUnique: vi.fn(), findFirst: vi.fn() },
}));
vi.mock("../config/database.js", () => ({ prisma: database }));

import { resolveSearchLocation } from "./resolve-search-location.js";
import { jobSearchSchema } from "../types/jobs.js";

const search = (location = "") => jobSearchSchema.parse({ query: "Backend Developer", location });

beforeEach(() => {
  vi.clearAllMocks();
  database.user.findUnique.mockResolvedValue({ defaultCountryCode: "IN", profile: { location: null, preferences: { locations: [] } } });
  database.geoLocation.findUnique.mockResolvedValue({ name: "India", countryCode: "IN" });
  database.geoLocation.findFirst.mockResolvedValue(null);
});

describe("effective job search location", () => {
  it("uses the explicit international location before Indian profile and account defaults", async () => {
    const result = await resolveSearchLocation("user", { ...search("London, United Kingdom"), locationCountryCode: "GB", locationKind: "city" });
    expect(result).toMatchObject({ location: "London, United Kingdom", locationCountryCode: "GB", locationKind: "city" });
  });

  it("resolves a typed Raipur city even when the client supplies India", async () => {
    database.geoLocation.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ name: "Raipur", countryCode: "IN" });
    const result = await resolveSearchLocation("user", { ...search("raipur"), locationCountryCode: "IN", locationKind: "custom" });
    expect(result).toMatchObject({ location: "raipur", locationCountryCode: "IN", locationKind: "city" });
    expect(database.geoLocation.findFirst).toHaveBeenCalledTimes(2);
  });

  it("uses the first profile preference before the account country", async () => {
    database.user.findUnique.mockResolvedValue({ defaultCountryCode: "IN", profile: { location: "Pune", preferences: { locations: ["Bangalore, India"] } } });
    database.geoLocation.findFirst.mockResolvedValueOnce({ name: "India", countryCode: "IN" }).mockResolvedValueOnce({ name: "Bengaluru", countryCode: "IN" });
    expect(await resolveSearchLocation("user", search())).toMatchObject({ location: "Bengaluru, India", locationCountryCode: "IN", locationKind: "city" });
  });

  it("falls back to the account country and rejects an absent location", async () => {
    database.geoLocation.findFirst.mockResolvedValue({ name: "India", countryCode: "IN" });
    expect(await resolveSearchLocation("user", search())).toMatchObject({ location: "India", locationCountryCode: "IN", locationKind: "country" });
    database.user.findUnique.mockResolvedValue({ defaultCountryCode: null, profile: null });
    database.geoLocation.findUnique.mockResolvedValue(null);
    await expect(resolveSearchLocation("user", search())).rejects.toMatchObject({ code: "LOCATION_REQUIRED" });
  });
});
