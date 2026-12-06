import { describe, expect, it } from "vitest";
import { candidateProfileSchema } from "../types/profile.js";
import { planResumeSearch, planResumeSearches } from "./resume-search-planner.js";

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

  it("does not search for a degree or location mistakenly extracted as a headline", () => {
    const profile = candidateProfileSchema.parse({ headline: "B.Tech in Computer Science Engineering (Artificial Intelligence) Bhilai, Chhattisgarh", skills: ["Python"] });
    expect(planResumeSearch(profile)).toBeNull();
    expect(planResumeSearch(candidateProfileSchema.parse({ ...profile, preferences: { targetRoles: ["Backend Developer"] } }))?.query).toBe("Backend Developer");
  });

  it("plans up to three distinct preferred locations and handles worldwide", () => {
    const profile = candidateProfileSchema.parse({ headline: "Backend Developer", preferences: { locations: ["Bengaluru, Karnataka, India", "London, England, United Kingdom", "Worldwide", "Worldwide"] } });
    expect(planResumeSearches(profile).map((plan) => plan.location)).toEqual(["Bengaluru, Karnataka, India", "London, England, United Kingdom", ""]);
    expect(planResumeSearches(profile)[2].locationKind).toBe("worldwide");
  });
});
