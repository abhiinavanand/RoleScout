import { describe, expect, it } from "vitest";
import { candidateProfileSchema } from "../types/profile.js";
import { planResumeSearch } from "./resume-search-planner.js";

describe("planResumeSearch", () => {
  it("uses reviewed role and preferences without inventing missing criteria", () => {
    const profile = candidateProfileSchema.parse({ headline: "Frontend Engineer", preferences: { targetRoles: ["Backend Engineer"], locations: ["Raipur"], workModes: ["remote"], employmentTypes: ["full-time"] } });
    expect(planResumeSearch(profile)).toMatchObject({ query: "Backend Engineer", location: "Raipur", remote: true, employmentType: "FULL_TIME" });
  });

  it("requires an actual role and does not force remote-only for mixed preferences", () => {
    expect(planResumeSearch(candidateProfileSchema.parse({ skills: ["React"] }))).toBeNull();
    const plan = planResumeSearch(candidateProfileSchema.parse({ headline: "Engineer", preferences: { workModes: ["remote", "hybrid"] } }));
    expect(plan?.remote).toBeUndefined();
  });
});
