import { MATCH_WEIGHT_TOTAL, MATCH_WEIGHTS } from "./matching.constants.js";
import type { MatchDimension, MatchResult, MatchingCandidate, MatchingJob, SkillsMatchDimension } from "./matching.types.js";
import { canonicalizeSkillList, extractJobSeniority, extractJobSkills, parseExperienceRange, roleTokens } from "./matching.utils.js";

export function calculateMatch(candidate: MatchingCandidate, job: MatchingJob): MatchResult {
  const breakdown = {
    skills: calculateSkills(candidate, job),
    experience: calculateExperience(candidate, job),
    role: calculateRole(candidate, job),
    location: calculateLocation(candidate, job),
    employmentType: calculateEmploymentType(candidate, job),
    salary: calculateSalary(candidate, job),
  };

  const dimensions = Object.values(breakdown);
  const availableWeight = dimensions.filter((dimension) => dimension.available).reduce((total, dimension) => total + dimension.weight, 0);
  const weightedScore = dimensions.reduce((total, dimension) => total + (dimension.available ? (dimension.score ?? 0) * dimension.weight : 0), 0);
  // Unknown dimensions are neutral rather than silently boosting a match based on one known skill.
  const weightedSuitability = availableWeight === 0 ? 0 : Math.round((weightedScore + 50 * (MATCH_WEIGHT_TOTAL - availableWeight)) / MATCH_WEIGHT_TOTAL);
  const experienceMismatch = breakdown.experience.available && (breakdown.experience.score ?? 100) <= 25;
  const strongExperienceRequirement = (structuredExperienceRange(job.rawData) ?? parseExperienceRange(`${job.title} ${job.description}`))?.minimum;
  const seniority = extractJobSeniority(job.title, job.description);
  const capForExperience = experienceMismatch && (seniority === "senior" || (strongExperienceRequirement ?? 0) >= 4);
  const score = capForExperience ? Math.min(weightedSuitability, 60) : weightedSuitability;
  const recognizedSkills = breakdown.skills.matched.length + breakdown.skills.missing.length;
  const confidence = Math.round(availableWeight * 0.7 + Math.min(recognizedSkills, 5) * 6);
  return { score: clamp(score), technicalScore: breakdown.skills.score, suitabilityNote: capForExperience
    ? "Overall suitability is limited by a stated seniority or experience mismatch; technical skills are shown separately." : null,
    confidence: clamp(confidence), breakdown };
}

function calculateSkills(candidate: MatchingCandidate, job: MatchingJob): SkillsMatchDimension {
  const candidateSkills = canonicalizeSkillList(candidate.skills);
  const requiredSkills = extractJobSkills(job);
  if (requiredSkills.length === 0) {
    return { ...unavailable(MATCH_WEIGHTS.skills, "The job does not provide structured or recognizable skill requirements."), matched: [], missing: [] };
  }
  const candidateSet = new Set(candidateSkills.map((skill) => skill.toLowerCase()));
  const matched = requiredSkills.filter((skill) => candidateSet.has(skill.toLowerCase()));
  const missing = requiredSkills.filter((skill) => !candidateSet.has(skill.toLowerCase()));
  return {
    score: Math.round((matched.length / requiredSkills.length) * 100),
    weight: MATCH_WEIGHTS.skills,
    available: true,
    reason: `${matched.length} of ${requiredSkills.length} recognized job skills match.`,
    matched,
    missing,
  };
}

function calculateExperience(candidate: MatchingCandidate, job: MatchingJob): MatchDimension {
  const range = structuredExperienceRange(job.rawData) ?? parseExperienceRange(`${job.title} ${job.description}`);
  const seniority = extractJobSeniority(job.title, job.description);
  const professionalRoles = candidate.experience.filter((item) => item.kind === "professional" && !/\bintern(ship)?\b/i.test(`${item.role} ${item.name}`));
  if (candidate.yearsOfExperience === null) {
    if (seniority === "senior" && professionalRoles.length === 0) {
      return available(MATCH_WEIGHTS.experience, 20, "This is explicitly a senior role, while the profile has no verified professional employment; internships and projects are not counted as professional years.");
    }
    return unavailable(MATCH_WEIGHTS.experience, "Candidate professional experience is unavailable.");
  }
  if (!range) {
    if (seniority === "senior" && candidate.yearsOfExperience < 3) {
      return available(MATCH_WEIGHTS.experience, 25, "The listing explicitly asks for a senior role, while the profile states fewer than three years of experience; no numeric job minimum was assumed.");
    }
    return unavailable(MATCH_WEIGHTS.experience, "The job does not provide a recognizable experience requirement.");
  }
  const years = candidate.yearsOfExperience;
  if (years >= range.minimum && (range.maximum === null || years <= range.maximum)) {
    return available(MATCH_WEIGHTS.experience, 100, `Candidate experience matches the ${range.minimum}${range.maximum === null ? "+" : `-${range.maximum}`} year requirement.`);
  }
  const distance = years < range.minimum ? range.minimum - years : years - (range.maximum ?? range.minimum);
  return available(MATCH_WEIGHTS.experience, Math.max(0, 100 - distance * 25), `Candidate has ${years} years versus the stated ${range.minimum}${range.maximum === null ? "+" : `-${range.maximum}`} year requirement.`);
}

function candidateRolePhrases(candidate: MatchingCandidate): string[] {
  const headline = candidate.headline && !/\b(b\.?tech|m\.?tech|bachelor|master|degree|university|college)\b/i.test(candidate.headline)
    ? [candidate.headline] : [];
  const raw = [...(candidate.preferences?.targetRoles ?? []), ...candidate.experience.map((item) => item.role), ...headline];
  return [...new Set(raw.flatMap((phrase) => {
    const trimmed = phrase.trim();
    if (!trimmed) return [];
    const parts = trimmed.split(/\s*(?:&|\/|\||,|\band\b)\s*/i).map((part) => part.trim()).filter(Boolean);
    return parts.length > 1 ? [trimmed, ...parts] : [trimmed];
  }))];
}

function calculateRole(candidate: MatchingCandidate, job: MatchingJob): MatchDimension {
  const phrases = candidateRolePhrases(candidate);
  if (!phrases.length || !job.title.trim()) return unavailable(MATCH_WEIGHTS.role, "Candidate target role or job title is unavailable.");
  const jobTokens = roleTokens(job.title);
  if (jobTokens.size === 0) return unavailable(MATCH_WEIGHTS.role, "Candidate target role or job title is unavailable.");
  let bestScore = 0;
  for (const phrase of phrases) {
    const candidateTokens = roleTokens(phrase);
    if (!candidateTokens.size) continue;
    const overlap = [...jobTokens].filter((token) => candidateTokens.has(token)).length;
    if (overlap === 0) continue;
    const score = Math.min(100, Math.round((overlap / Math.max(candidateTokens.size, jobTokens.size)) * 100) + 25);
    if (score > bestScore) bestScore = score;
  }
  if (bestScore === 0) return available(MATCH_WEIGHTS.role, 0, "Job title has no meaningful role-token overlap with the candidate profile.");
  return available(MATCH_WEIGHTS.role, bestScore, "Job title shares meaningful role terms with the candidate profile.");
}

function calculateLocation(candidate: MatchingCandidate, job: MatchingJob): MatchDimension {
  const candidateLocation = (candidate.preferences?.locations.join(" ") || candidate.location)?.trim();
  const jobLocation = job.location?.trim();
  const workplace = job.workplaceType?.toLowerCase() ?? "";
  if (!candidateLocation && candidate.preferences?.workModes.includes("remote") && workplace.includes("remote")) return available(MATCH_WEIGHTS.location, 100, "Profile preference and job both indicate remote work.");
  if (!candidateLocation || (!jobLocation && !workplace)) return unavailable(MATCH_WEIGHTS.location, "Candidate or job location/work mode is unavailable.");
  if (workplace.includes("remote") && (candidate.preferences?.workModes.includes("remote") || candidateLocation.toLowerCase().includes("remote"))) return available(MATCH_WEIGHTS.location, 100, "Profile preference and job both indicate remote work.");
  if (jobLocation && [...locationTokens(candidateLocation)].some((token) => locationTokens(jobLocation).has(token))) {
    return available(MATCH_WEIGHTS.location, 100, "Candidate and job locations overlap.");
  }
  if (workplace.includes("remote")) return available(MATCH_WEIGHTS.location, 75, "The job is remote; precise candidate location compatibility is not required.");
  if (candidate.preferences?.willingToRelocate) return available(MATCH_WEIGHTS.location, 60, "Locations differ, but the candidate is willing to relocate.");
  return available(MATCH_WEIGHTS.location, 25, "Candidate and job locations do not overlap.");
}

function calculateEmploymentType(candidate: MatchingCandidate, job: MatchingJob): MatchDimension {
  const preferences = candidate.preferences?.employmentTypes ?? [];
  if (preferences.length === 0 || !job.employmentType) return unavailable(MATCH_WEIGHTS.employmentType, "Employment preference or job employment type is unavailable.");
  const normalized = job.employmentType.toLowerCase().replace(/[\s_]+/g, "-");
  return available(MATCH_WEIGHTS.employmentType, preferences.some((type) => normalized.includes(type)) ? 100 : 0, "Compared the selected employment types with the job listing.");
}

function calculateSalary(candidate: MatchingCandidate, job: MatchingJob): MatchDimension {
  const minimum = candidate.preferences?.minimumSalary;
  if (minimum === null || minimum === undefined || job.salaryMax === null || !candidate.preferences?.salaryCurrency || !job.salaryCurrency) return unavailable(MATCH_WEIGHTS.salary, "A comparable salary preference or job salary range is unavailable.");
  if (candidate.preferences.salaryCurrency.toUpperCase() !== job.salaryCurrency.toUpperCase()) return unavailable(MATCH_WEIGHTS.salary, "Salary currencies differ; no conversion was assumed.");
  return available(MATCH_WEIGHTS.salary, job.salaryMax >= minimum ? 100 : 0, "Compared the job's maximum stated salary with the selected minimum in the same currency.");
}

function available(weight: number, score: number, reason: string): MatchDimension {
  return { score: clamp(score), weight, available: true, reason };
}

function unavailable(weight: number, reason: string): MatchDimension {
  return { score: null, weight, available: false, reason };
}

function locationTokens(value: string): Set<string> {
  return new Set(value.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length > 2));
}

function clamp(value: number): number {
  return Math.min(100, Math.max(0, value));
}

function structuredExperienceRange(value: unknown): { minimum: number; maximum: number | null } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.minimumYears !== "number" || !Number.isInteger(record.minimumYears) || record.minimumYears < 0) return null;
  const maximum = record.maximumYears;
  if (maximum !== null && maximum !== undefined && (typeof maximum !== "number" || !Number.isInteger(maximum) || maximum < record.minimumYears)) return null;
  return { minimum: record.minimumYears, maximum: typeof maximum === "number" ? maximum : null };
}
