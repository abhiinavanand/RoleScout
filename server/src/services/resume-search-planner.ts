import { jobSearchSchema, type JobSearchParams } from "../types/jobs.js";
import type { CandidateProfileData } from "../types/profile.js";

const employmentTypes = { "full-time": "FULL_TIME", "part-time": "PART_TIME", contract: "CONTRACTOR", internship: "INTERN" } as const;
const experienceLevels = { entry: "ENTRY_LEVEL", mid: "MID_LEVEL", senior: "SENIOR_LEVEL" } as const;
const MAX_PLANS = 10;

export type CareerSuggestions = { suggestedRoles?: string[]; experienceLevel?: "entry" | "mid" | "senior" | null };

function careerPaths(profile: CandidateProfileData): string[] {
  const skills = profile.skills.map((skill) => skill.toLowerCase());
  const projectText = profile.projects
    .map((project) => `${project.name} ${project.description} ${project.technologies.join(" ")} ${project.responsibilities.join(" ")}`)
    .join(" ")
    .toLowerCase();
  const experienceText = profile.experience
    .map((item) => `${item.role} ${item.name} ${item.description} ${item.technologies.join(" ")} ${item.responsibilities.join(" ")}`)
    .join(" ")
    .toLowerCase();
  const evidenceText = `${projectText} ${experienceText}`;
  const has = (pattern: RegExp) => skills.some((skill) => pattern.test(skill)) || pattern.test(evidenceText);
  const backendEvidence = [
    /(?:node(?:\.js|js)?|express|python|django|fastapi|flask|java\b|spring(?:\s*boot)?|go(?:lang)?|ruby|rails|php|laravel|nest(?:\.js|js)?|\.net|c#)/i,
    /(?:rest|api|graphql|grpc|websocket|microservice|back[- ]?end)/i,
    /(?:sql|postgres(?:ql)?|mysql|mongodb|redis|kafka|rabbitmq)/i,
  ].filter(has).length;
  const devopsEvidence = [
    /(?:docker|docker compose|container)/i,
    /(?:kubernetes|\bk8s\b|helm|argo\s*cd)/i,
    /(?:terraform|ansible|infrastructure|aws|gcp|azure)/i,
    /(?:jenkins|github actions|ci\/cd|gitlab ci|prometheus|grafana|loki|nginx)/i,
  ].filter(has).length;
  const frontendEvidence = [
    /(?:react|next\.?js|vue|angular|svelte)/i,
    /(?:typescript|javascript|html|css|tailwind)/i,
    /(?:front[- ]?end|ui|dom|spa)/i,
  ].filter(has).length;
  const roles: string[] = [];
  if (backendEvidence >= 2) roles.push("Backend Developer");
  if (devopsEvidence >= 2) roles.push("DevOps Engineer");
  if (frontendEvidence >= 2) {
    if (backendEvidence >= 2) roles.push("Full Stack Developer");
    else roles.push("Frontend Developer");
  }
  return roles;
}

function normalizedRole(value: string): string | null {
  const role = value.replace(/\s+/g, " ").trim();
  if (!role || role.length > 100 || /[@|\n\r]|\b(?:b\.?tech|m\.?tech|bachelor|master|degree|university|college)\b/i.test(role)) return null;
  return role;
}

export function suggestedSearchRoles(profile: CandidateProfileData, suggestions: CareerSuggestions = {}): string[] {
  const evidenced = careerPaths(profile);
  const geminiRoles = (suggestions.suggestedRoles ?? []).flatMap((role) => {
    const normalized = normalizedRole(role);
    if (!normalized) return [];
    if (/\b(back[- ]?end|server[- ]?side)\b/i.test(normalized) && evidenced.includes("Backend Developer")) return ["Backend Developer"];
    if (/\b(devops|platform|site reliability|\bsre\b|cloud[- ]native|infrastructure)\b/i.test(normalized) && evidenced.includes("DevOps Engineer")) return ["DevOps Engineer"];
    if (/\bfull[- ]?stack\b/i.test(normalized) && evidenced.includes("Full Stack Developer")) return ["Full Stack Developer"];
    if (/\bfront[- ]?end\b/i.test(normalized) && evidenced.includes("Frontend Developer")) return ["Frontend Developer"];
    return [];
  });
  return [...new Set([...geminiRoles, ...evidenced])];
}

function selectedRoles(profile: CandidateProfileData, suggestions: CareerSuggestions): string[] {
  const reviewed = profile.preferences.targetRoles.map(normalizedRole).filter((role): role is string => Boolean(role));
  if (reviewed.length) return [...new Set(reviewed)].slice(0, 3);
  const inferred = suggestedSearchRoles(profile, suggestions);
  if (inferred.length) return inferred.slice(0, 2);
  const headline = profile.headline ?? "";
  if (/\bfull[- ]?stack\b/i.test(headline)) return ["Full Stack Developer"];
  if (/\bfront[- ]?end\b/i.test(headline)) return ["Frontend Developer"];
  if (/\bback[- ]?end\b/i.test(headline)) return ["Backend Developer"];
  if (/\bdevops\b/i.test(headline)) return ["DevOps Engineer"];
  return [];
}

function searchLocations(profile: CandidateProfileData): string[] {
  const preferred = [...new Set(profile.preferences.locations.map((location) => location.trim()).filter(Boolean))].slice(0, 3);
  return preferred.length ? preferred : [profile.location?.trim() ?? ""];
}

function searchPlan(profile: CandidateProfileData, query: string, location: string): JobSearchParams {
  const remoteOnlyLocation = /^remote$/i.test(location);
  const worldwide = /^worldwide$/i.test(location) || remoteOnlyLocation;
  const employment = profile.preferences.employmentTypes[0];
  const experience = profile.preferences.experienceLevels[0];
  return jobSearchSchema.parse({
    query,
    location: worldwide ? "" : location,
    locationKind: worldwide ? "worldwide" : "custom",
    remote: remoteOnlyLocation || (profile.preferences.workModes.length === 1 && profile.preferences.workModes[0] === "remote") ? true : undefined,
    employmentType: employment ? employmentTypes[employment] : undefined,
    experienceLevel: experience ? experienceLevels[experience] : undefined,
    targetResults: 50,
    page: 1,
    limit: 20,
  });
}

function toInternRole(role: string): string | null {
  if (/\bintern(ship)?\b/i.test(role)) return null;
  if (/(?:Developer|Engineer)$/i.test(role)) return role.replace(/(?:Developer|Engineer)$/i, "Intern");
  return `${role} Intern`;
}

function toJuniorRole(role: string): string | null {
  if (/\b(?:junior|entry|intern|senior|lead|principal|staff)\b/i.test(role)) return null;
  return `Junior ${role}`;
}

export function planResumeSearches(profile: CandidateProfileData, suggestions: CareerSuggestions = {}): JobSearchParams[] {
  const roles = selectedRoles(profile, suggestions);
  if (!roles.length) return [];
  const locations = searchLocations(profile);
  const plans = locations.flatMap((location) => roles.map((role) => searchPlan(profile, role, location)));
  const preferredLevels = profile.preferences.experienceLevels;
  const hasProfessionalExperience = profile.experience.some((item) => item.kind === "professional" && !/\bintern(ship)?\b/i.test(item.role));
  const entryCandidate = preferredLevels.length > 0
    ? preferredLevels.includes("entry")
    : !hasProfessionalExperience && (suggestions.experienceLevel === "entry" || (suggestions.experienceLevel !== "mid" && suggestions.experienceLevel !== "senior"));
  const expandEntryVariants = entryCandidate && (!profile.preferences.targetRoles.length || preferredLevels.includes("entry"));
  if (expandEntryVariants) {
    for (const role of roles) {
      const junior = toJuniorRole(role);
      const intern = toInternRole(role);
      if (junior) plans.push(searchPlan(profile, junior, locations[0]));
      if (intern) plans.push(searchPlan(profile, intern, locations[0]));
    }
  }
  return [...new Map(plans.map((plan) => [`${plan.query.toLowerCase()}\0${plan.location.toLowerCase()}\0${Boolean(plan.remote)}`, plan])).values()].slice(0, MAX_PLANS);
}

export function planResumeSearch(profile: CandidateProfileData, suggestions: CareerSuggestions = {}): JobSearchParams | null {
  return planResumeSearches(profile, suggestions)[0] ?? null;
}
