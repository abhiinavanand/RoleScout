import { jobSearchSchema, type JobSearchParams } from "../types/jobs.js";
import type { CandidateProfileData } from "../types/profile.js";

const employmentTypes = { "full-time": "FULL_TIME", "part-time": "PART_TIME", contract: "CONTRACTOR", internship: "INTERN" } as const;
const experienceLevels = { entry: "ENTRY_LEVEL", mid: "MID_LEVEL", senior: "SENIOR_LEVEL" } as const;

export function planResumeSearch(profile: CandidateProfileData): JobSearchParams | null {
  const roles = [
    ...profile.preferences.targetRoles,
    profile.headline,
    ...profile.experience.map((item) => item.role || item.name),
  ];
  const query = roles.find((role) => role?.trim())?.trim();
  if (!query) return null;
  const employment = profile.preferences.employmentTypes[0];
  const experience = profile.preferences.experienceLevels[0];
  return jobSearchSchema.parse({
    query: query.slice(0, 200),
    location: (profile.preferences.locations[0] || profile.location || "").slice(0, 200),
    remote: profile.preferences.workModes.length === 1 && profile.preferences.workModes[0] === "remote" ? true : undefined,
    employmentType: employment ? employmentTypes[employment] : undefined,
    experienceLevel: experience ? experienceLevels[experience] : undefined,
    page: 1,
    limit: 20,
  });
}
