import { describe, expect, it } from "vitest";
import { extractJobSeniority, parseExperienceRange } from "./matching.utils.js";

describe("job experience requirements", () => {
  it("reads explicit year ranges and seniority without inventing a numeric senior minimum", () => {
    expect(parseExperienceRange("At least 5+ years of backend experience")).toEqual({ minimum: 5, maximum: null });
    expect(parseExperienceRange("3–5 years of professional experience")).toEqual({ minimum: 3, maximum: 5 });
    expect(parseExperienceRange("Minimum 4 years in backend development")).toEqual({ minimum: 4, maximum: null });
    expect(extractJobSeniority("Senior Backend Developer", "Build APIs")).toBe("senior");
    expect(parseExperienceRange("Senior Backend Developer. Build APIs")).toBeNull();
  });

  it("leaves unstated seniority unknown", () => {
    expect(extractJobSeniority("Backend Developer", "Build APIs using NodeJS")).toBeNull();
    expect(parseExperienceRange("Build APIs using NodeJS")).toBeNull();
    expect(parseExperienceRange("The company was founded 20 years ago. Build APIs using NodeJS.")).toBeNull();
  });
});
