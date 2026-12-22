import { describe, expect, it } from "vitest";
import { MATCH_WEIGHT_TOTAL, MATCH_WEIGHTS } from "./matching.constants.js";
import { calculateMatch } from "./matching.engine.js";
import type { MatchingCandidate, MatchingJob } from "./matching.types.js";

const candidate: MatchingCandidate = {
  headline: "Backend Developer",
  location: "Raipur",
  yearsOfExperience: 2,
  skills: ["JavaScript", "React.js", "Node", "Postgres", "TypeScript"],
  experience: [{ name: "Backend Developer", role: "Node.js Developer", description: "", technologies: [], evidence: "", achievements: [], kind: "professional", responsibilities: [], company: "", location: "", startDate: "", endDate: "" }],
};

function job(overrides: Partial<MatchingJob> = {}): MatchingJob {
  return {
    title: "Backend Engineer",
    location: "Raipur",
    workplaceType: "onsite",
    employmentType: "full-time",
    description: "2-4 years experience. JavaScript, Node.js, PostgreSQL, Docker and Redis.",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    rawData: null,
    ...overrides,
  };
}

describe("calculateMatch", () => {
  it("normalizes aliases and reports matched and missing skills", () => {
    const result = calculateMatch(candidate, job());
    expect(result.breakdown.skills.matched).toEqual(["JavaScript", "Node.js", "PostgreSQL"]);
    expect(result.breakdown.skills.missing).toEqual(["Docker", "Redis"]);
  });

  it("handles a perfect skill match and experience match", () => {
    const result = calculateMatch(candidate, job({ description: "2-4 years experience. JavaScript, Node.js, PostgreSQL, TypeScript." }));
    expect(result.breakdown.skills.score).toBe(100);
    expect(result.breakdown.experience.score).toBe(100);
    expect(result.score).toBeGreaterThan(80);
  });

  it("scores an experience mismatch lower without inventing experience", () => {
    const result = calculateMatch(candidate, job({ description: "5+ years experience. JavaScript." }));
    expect(result.breakdown.experience.score).toBe(25);
    expect(calculateMatch({ ...candidate, yearsOfExperience: null }, job()).breakdown.experience.available).toBe(false);
  });

  it("recognizes entry-level and unrelated roles", () => {
    expect(calculateMatch({ ...candidate, yearsOfExperience: 0 }, job({ title: "Junior Backend Developer", description: "Entry-level role. JavaScript." })).breakdown.experience.score).toBe(100);
    expect(calculateMatch(candidate, job({ title: "Graphic Designer", description: "2 years experience. Photoshop." })).breakdown.role.score).toBe(0);
  });

  it("scores location compatibility and remote work", () => {
    expect(calculateMatch(candidate, job()).breakdown.location.score).toBe(100);
    expect(calculateMatch(candidate, job({ location: "Bengaluru", workplaceType: "onsite" })).breakdown.location.score).toBe(25);
    expect(calculateMatch({ ...candidate, location: "Remote" }, job({ location: null, workplaceType: "remote" })).breakdown.location.score).toBe(100);
  });

  it("does not penalize unavailable optional dimensions", () => {
    const result = calculateMatch(candidate, job({ location: null, workplaceType: null, employmentType: null, salaryCurrency: null }));
    expect(result.breakdown.employmentType.available).toBe(false);
    expect(result.breakdown.salary.available).toBe(false);
    expect(result.score).toBeGreaterThan(0);
  });

  it("does not award a near-perfect score from one recognized skill alone", () => {
    const sparse = calculateMatch({ ...candidate, headline: "B.Tech in Computer Science", experience: [], yearsOfExperience: null, location: null }, job({ title: "Backend Developer", description: "Python", location: null, workplaceType: null, employmentType: null }));
    expect(sparse.breakdown.skills.available).toBe(true);
    expect(sparse.breakdown.skills.missing).toEqual(["Python"]);
    const oneMatch = calculateMatch({ ...candidate, headline: "B.Tech in Computer Science", experience: [], yearsOfExperience: null, location: null }, job({ title: "Backend Developer", description: "Node.js", location: null, workplaceType: null, employmentType: null }));
    expect(oneMatch.score).toBe(70);
    expect(oneMatch.confidence).toBe(34);
    expect(oneMatch.confidence).toBeLessThan(calculateMatch(candidate, job()).confidence);
  });

  it("uses explicit employment and salary preferences only with comparable job data", () => {
    const preferred: MatchingCandidate = { ...candidate, preferences: { targetRoles: ["Backend Engineer"], industries: [], locations: ["Raipur"], workModes: ["onsite"], employmentTypes: ["full-time"], minimumSalary: 100000, salaryCurrency: "INR", experienceLevels: [], willingToRelocate: false, excludedCompanies: [], excludedKeywords: [] } };
    const result = calculateMatch(preferred, job({ salaryMax: 120000, salaryCurrency: "INR" }));
    expect(result.breakdown.employmentType.score).toBe(100);
    expect(result.breakdown.salary.score).toBe(100);
    expect(calculateMatch(preferred, job({ salaryMax: 120000, salaryCurrency: "USD" })).breakdown.salary.available).toBe(false);
    expect(calculateMatch(preferred, job({ employmentType: "contract", salaryMax: 90000, salaryCurrency: "INR" })).breakdown.employmentType.score).toBe(0);
  });

  it("uses structured raw skill requirements when available", () => {
    const result = calculateMatch(candidate, job({ rawData: { requiredSkills: ["TS", "Docker"] }, description: "2 years experience." }));
    expect(result.breakdown.skills.matched).toEqual(["TypeScript"]);
    expect(result.breakdown.skills.missing).toEqual(["Docker"]);
  });

  it("recognizes NodeJS and REST APIs while keeping SQL and PostgreSQL distinct", () => {
    const aligned = calculateMatch({ ...candidate, skills: ["NodeJS", "REST APIs", "SQL"] }, job({ description: "Node.js, REST API and PostgreSQL" }));
    expect(aligned.breakdown.skills.matched).toEqual(["Node.js", "REST"]);
    expect(aligned.breakdown.skills.missing).toEqual(["PostgreSQL"]);
    expect(calculateMatch({ ...candidate, skills: ["PostgreSQL"] }, job({ rawData: { requiredSkills: ["SQL"] }, description: "SQL" })).breakdown.skills.missing).toEqual(["SQL"]);
  });

  it("keeps technical compatibility separate and downranks unsupported senior roles", () => {
    const intern = { ...candidate, skills: ["NodeJS", "PostgreSQL", "REST APIs"], yearsOfExperience: null, experience: [{ ...candidate.experience[0], kind: "internship" as const }] };
    const senior = calculateMatch(intern, job({ title: "Senior Backend Developer", description: "NodeJS, PostgreSQL and REST APIs." }));
    const junior = calculateMatch(intern, job({ title: "Junior Backend Developer", description: "NodeJS, PostgreSQL and REST APIs." }));
    expect(senior.breakdown.experience.score).toBe(20);
    expect(senior.technicalScore).toBe(100);
    expect(senior.score).toBeLessThanOrEqual(60);
    expect(junior.score).toBeGreaterThan(senior.score);
    expect(senior.suitabilityNote).toMatch(/seniority/);
  });

  it("leaves unstated requirements unknown", () => {
    const sparse = calculateMatch({ ...candidate, yearsOfExperience: null, experience: [] }, job({ title: "Backend Developer", description: "Build useful software." }));
    expect(sparse.technicalScore).toBeNull();
    expect(sparse.breakdown.skills.available).toBe(false);
    expect(sparse.breakdown.experience.available).toBe(false);
  });

  it("does not treat an academic headline as a target role and recognizes YoE", () => {
    const academic = { ...candidate, headline: "B.Tech in Computer Science Engineering", experience: [] };
    const result = calculateMatch(academic, job({ title: "Senior Backend Developer", description: "7+ YoE. Golang, PHP and Spring Boot." }));
    expect(result.breakdown.role.available).toBe(false);
    expect(result.breakdown.experience.score).toBe(0);
    expect(result.breakdown.skills.missing).toEqual(["Go", "PHP", "Spring Boot"]);
  });

  it("is deterministic and clamps scores", () => {
    const first = calculateMatch(candidate, job());
    expect(calculateMatch(candidate, job())).toEqual(first);
    expect(first.score).toBeGreaterThanOrEqual(0);
    expect(first.score).toBeLessThanOrEqual(100);
  });

  it("keeps centralized weights valid", () => {
    expect(MATCH_WEIGHT_TOTAL).toBe(100);
    expect(Object.values(MATCH_WEIGHTS).reduce((sum, weight) => sum + weight, 0)).toBe(100);
  });

  it("matches both Backend and DevOps roles without diluting role relevance", () => {
    const combined: MatchingCandidate = {
      ...candidate,
      headline: "Backend & DevOps Developer",
      yearsOfExperience: null,
      skills: ["Node.js", "PostgreSQL", "Docker", "Kubernetes", "Jenkins", "Terraform", "GitHub Actions"],
      experience: [{ ...candidate.experience[0], role: "Backend & DevOps Intern", kind: "internship" }],
      preferences: { targetRoles: ["Backend Developer", "DevOps Engineer"], industries: [], locations: [], workModes: [], employmentTypes: [], minimumSalary: null, salaryCurrency: null, experienceLevels: [], willingToRelocate: false, excludedCompanies: [], excludedKeywords: [] },
    };
    const devopsMatch = calculateMatch(combined, job({ title: "DevOps Engineer", description: "Docker, Kubernetes, Terraform, Jenkins and CI/CD." }));
    const backendMatch = calculateMatch(combined, job({ title: "Backend Developer", description: "Node.js and PostgreSQL." }));
    expect(devopsMatch.breakdown.role.score).toBe(100);
    expect(backendMatch.breakdown.role.score).toBe(100);
    expect(devopsMatch.breakdown.skills.matched).toEqual(expect.arrayContaining(["Docker", "Kubernetes", "Terraform", "Jenkins"]));
  });
});
