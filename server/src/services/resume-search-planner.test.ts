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
    const plan = planResumeSearch(candidateProfileSchema.parse({ headline: "Frontend Engineer", preferences: { workModes: ["remote", "hybrid"] } }));
    expect(plan?.remote).toBeUndefined();
  });

  it("does not search for a degree or location mistakenly extracted as a headline", () => {
    const profile = candidateProfileSchema.parse({ headline: "B.Tech in Computer Science Engineering (Artificial Intelligence) Bhilai, Chhattisgarh", skills: ["Python"] });
    expect(planResumeSearch(profile)).toBeNull();
    expect(planResumeSearch(candidateProfileSchema.parse({ ...profile, preferences: { targetRoles: ["Backend Developer"] } }))?.query).toBe("Backend Developer");
  });

  it("plans up to three distinct preferred locations and handles worldwide", () => {
    const profile = candidateProfileSchema.parse({ headline: "Backend Developer", preferences: { locations: ["Bengaluru, Karnataka, India", "London, England, United Kingdom", "Worldwide", "Worldwide"] } });
    expect(planResumeSearches(profile).slice(0, 3).map((plan) => plan.location)).toEqual(["Bengaluru, Karnataka, India", "London, England, United Kingdom", ""]);
    expect(planResumeSearches(profile)[2].locationKind).toBe("worldwide");
  });

  it("splits a combined Backend and DevOps resume into evidenced entry-level career paths", () => {
    const profile = candidateProfileSchema.parse({ headline: "Backend & DevOps Developer", location: "Raipur, India",
      skills: ["Node.js", "Python", "REST", "PostgreSQL", "Docker", "Kubernetes", "Jenkins", "Terraform", "GitHub Actions"],
      projects: [{ name: "Deployment Platform", technologies: ["Docker", "Terraform"] }],
      experience: [{ name: "Backend Intern", role: "Backend Intern", company: "Example", kind: "internship" }] });
    const plans = planResumeSearches(profile, { suggestedRoles: ["Backend Developer", "DevOps Engineer", "Unrelated Dentist"], experienceLevel: "entry" });
    expect(plans.map((plan) => plan.query)).toEqual(["Backend Developer", "DevOps Engineer", "Junior Backend Developer", "Backend Intern", "Junior DevOps Engineer", "DevOps Intern"]);
    expect(plans.every((plan) => plan.location === "Raipur, India" && plan.targetResults === 50)).toBe(true);
    expect(plans.some((plan) => plan.query.includes("&"))).toBe(false);
    expect(planResumeSearches(profile, {}).map((plan) => plan.query)).toContain("DevOps Engineer");
  });

  it("keeps reviewed roles and explicit locations authoritative", () => {
    const profile = candidateProfileSchema.parse({ headline: "Backend & DevOps Developer", skills: ["Docker", "Kubernetes"],
      preferences: { targetRoles: ["DevOps Engineer"], locations: ["Bengaluru, India", "Worldwide"], workModes: ["remote"] } });
    const plans = planResumeSearches(profile, { suggestedRoles: ["Backend Developer"] });
    expect(plans.map((plan) => plan.query)).toEqual(["DevOps Engineer", "DevOps Engineer"]);
    expect(plans.map((plan) => plan.locationKind)).toEqual(["custom", "worldwide"]);
    expect(plans.every((plan) => plan.remote)).toBe(true);
  });

  it("plans Backend and DevOps queries deterministically from experience and projects when Gemini is unavailable", () => {
    const profile = candidateProfileSchema.parse({
      headline: "Backend & DevOps Developer",
      location: "Raipur, India",
      experience: [{ name: "Backend & DevOps Intern", role: "Backend & DevOps Intern", kind: "internship", technologies: ["Node.js", "PostgreSQL", "Docker", "GitHub Actions"] }],
      projects: [{ name: "Infra Runner", technologies: ["Kubernetes", "Terraform", "Jenkins"], responsibilities: ["Built REST APIs"] }],
    });
    const plans = planResumeSearches(profile, {});
    expect(plans.map((plan) => plan.query)).toEqual(["Backend Developer", "DevOps Engineer", "Junior Backend Developer", "Backend Intern", "Junior DevOps Engineer", "DevOps Intern"]);
    expect(plans.every((plan) => plan.location === "Raipur, India")).toBe(true);
  });

  it("respects explicit experience level preferences and handles Remote location preferences", () => {
    const midCandidate = candidateProfileSchema.parse({
      headline: "Backend & DevOps Developer",
      location: "Raipur, India",
      skills: ["Node.js", "REST", "PostgreSQL", "Docker", "Kubernetes", "Terraform"],
      preferences: { experienceLevels: ["mid"] },
    });
    expect(planResumeSearches(midCandidate, { experienceLevel: "entry" }).map((plan) => plan.query)).toEqual(["Backend Developer", "DevOps Engineer"]);

    const entryReviewed = candidateProfileSchema.parse({
      headline: "Backend & DevOps Developer",
      skills: ["Node.js", "REST", "PostgreSQL", "Docker", "Kubernetes", "Terraform"],
      preferences: { targetRoles: ["Site Reliability"], locations: ["Remote"], experienceLevels: ["entry"] },
    });
    const entryPlans = planResumeSearches(entryReviewed, {});
    expect(entryPlans.map((plan) => plan.query)).toEqual(["Site Reliability", "Junior Site Reliability", "Site Reliability Intern"]);
    expect(entryPlans.every((plan) => plan.location === "" && plan.locationKind === "worldwide" && plan.remote === true)).toBe(true);
  });

  it("does not let an old extracted entry suggestion override corrected professional experience", () => {
    const profile = candidateProfileSchema.parse({ headline: "Backend Developer", skills: ["Node.js", "PostgreSQL", "REST"],
      experience: [{ name: "Backend Engineer", role: "Backend Engineer", company: "Example", kind: "professional" }] });
    expect(planResumeSearches(profile, { experienceLevel: "entry" }).map((plan) => plan.query)).toEqual(["Backend Developer"]);
  });
});
