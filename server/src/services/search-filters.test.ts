import { describe, expect, it } from "vitest";
import { normalizeStoredSearchFilters, parseHistoricalSearchFilters, toStoredSearchFilters } from "./search-filters.js";
import { jobSearchSchema } from "../types/jobs.js";

describe("search filter persistence", () => {
  it.each([
    [{}, { page: 1, limit: 20 }],
    [{ employmentType: "FULL_TIME" }, { employmentType: "FULL_TIME", page: 1, limit: 20 }],
    [{ experienceLevel: "MID_LEVEL" }, { experienceLevel: "MID_LEVEL", page: 1, limit: 20 }],
    [{ employmentType: "FULL_TIME", experienceLevel: "MID_LEVEL" }, { employmentType: "FULL_TIME", experienceLevel: "MID_LEVEL", page: 1, limit: 20 }],
  ])("stores provided filters without null values", (optionalFilters, expected) => {
    expect(toStoredSearchFilters(jobSearchSchema.parse({
      query: "Backend Developer",
      location: "Banglore",
      remote: false,
      page: 1,
      limit: 20,
      ...optionalFilters,
    }))).toEqual({ remote: false, ...expected });
  });

  it("normalizes legacy nullable database filters before strict validation", () => {
    expect(normalizeStoredSearchFilters({
      remote: false,
      employmentType: null,
      experienceLevel: null,
      page: 1,
      limit: 20,
    })).toEqual({ remote: false, page: 1, limit: 20 });
  });

  it("preserves recognized historical values and flags unsupported values", () => {
    expect(parseHistoricalSearchFilters({ remote: true, employmentType: "Full-time", experienceLevel: "Unknown level", page: 1 })).toEqual({
      filters: { remote: true, employmentType: "FULL_TIME", page: 1 },
      unsupportedFilters: ["experience level"],
    });
    expect(parseHistoricalSearchFilters({ employmentType: "Flexible", experienceLevel: "Mid-level" })).toEqual({
      filters: { experienceLevel: "MID_LEVEL" },
      unsupportedFilters: ["employment type"],
    });
    expect(parseHistoricalSearchFilters("malformed")).toEqual({ filters: {}, unsupportedFilters: ["stored filters"] });
  });
});
