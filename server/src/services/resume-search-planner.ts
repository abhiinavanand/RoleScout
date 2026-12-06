import { jobSearchSchema, type JobSearchParams } from "../types/jobs.js";
import type { CandidateProfileData } from "../types/profile.js";

const employmentTypes = { "full-time": "FULL_TIME", "part-time": "PART_TIME", contract: "CONTRACTOR", internship: "INTERN" } as const;
const experienceLevels = { entry: "ENTRY_LEVEL", mid: "MID_LEVEL", senior: "SENIOR_LEVEL" } as const;

export function planResumeSearch(profile: CandidateProfileData): JobSearchParams | null {
  const roles = [
    ...profile.preferences.targetRoles,
    ...profile.experience.map((item) => item.role),
    profile.headline,
  ];
  const query = roles.find((role) => role?.trim() && !/\b(b\.?tech|m\.?tech|bachelor|master|degree|university|college)\b/i.test(role))?.trim();
  if (!query) return null;
  const employment = profile.preferences.employmentTypes[0];
  const experience = profile.preferences.experienceLevels[0];
  const preferredLocation = profile.preferences.locations[0] || profile.location || "";
  return jobSearchSchema.parse({
    query: query.slice(0, 200),
    location: /^worldwide$/i.test(preferredLocation) ? "" : preferredLocation.slice(0, 200),
    locationKind: /^worldwide$/i.test(preferredLocation) ? "worldwide" : "custom",
    remote: profile.preferences.workModes.length === 1 && profile.preferences.workModes[0] === "remote" ? true : undefined,
    employmentType: employment ? employmentTypes[employment] : undefined,
    experienceLevel: experience ? experienceLevels[experience] : undefined,
    page: 1,
    limit: 20,
  });
}

export function planResumeSearches(profile: CandidateProfileData): JobSearchParams[] {
  const first = planResumeSearch(profile);
  if (!first) return [];
  const locations = [...new Set(profile.preferences.locations.map((location) => location.trim()).filter(Boolean))].slice(0, 3);
  if (locations.length <= 1) return [first];
  return locations.map((location) => jobSearchSchema.parse({
    ...first,
    location: /^worldwide$/i.test(location) ? "" : location,
    locationKind: /^worldwide$/i.test(location) ? "worldwide" : "custom",
  }));
}
