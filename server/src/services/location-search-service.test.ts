import { describe, expect, it, vi } from "vitest";
import { LocationSearchService, normalizeLocationAlias } from "./location-search-service.js";

describe("local worldwide location search", () => {
  it("prefers the account country and maps city and country results", async () => {
    const lookup = vi.fn().mockResolvedValue([
      { id: 1, name: "Bengaluru", kind: "city", countryCode: "IN", admin1Code: "19", countryName: "India" },
      { id: -2, name: "India", kind: "country", countryCode: "IN", admin1Code: null, countryName: "India" },
    ]);
    const service = new LocationSearchService(lookup, async () => "IN");
    const result = await service.search("Bangalore", "user-1");
    expect(lookup).toHaveBeenCalledWith("Bangalore", "IN");
    expect(result.locations.map((place) => place.canonicalName)).toEqual(["Bengaluru, India", "India"]);
    expect(normalizeLocationAlias("Bangalore, India")).toBe("Bengaluru, India");
  });

  it("returns an empty local result without requiring an external credential", async () => {
    const service = new LocationSearchService(async () => [], async () => null);
    expect(await service.search("Small Town")).toEqual({ locations: [], configured: true });
  });
});
