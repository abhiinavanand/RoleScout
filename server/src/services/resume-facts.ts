import { z } from "zod";
import type { CandidateProfileData } from "../types/profile.js";

export const resumeFactsSchema = z.object({
  professionalSummary: z.string().nullable(),
  technicalSkills: z.array(z.string()),
  softSkills: z.array(z.string()),
  programmingLanguages: z.array(z.string()),
  frameworks: z.array(z.string()),
  tools: z.array(z.string()),
  experience: z.array(z.object({ role: z.string(), company: z.string() })),
  internships: z.array(z.object({ role: z.string(), company: z.string() })),
  education: z.array(z.string()),
  certifications: z.array(z.string()),
  projects: z.array(z.string()),
  industries: z.array(z.string()),
  yearsOfExperience: z.number().nullable(),
  seniority: z.enum(["entry", "mid", "senior"]).nullable(),
  relevantRoles: z.array(z.string()),
  suggestions: z.array(z.string()),
  suggestedRoles: z.array(z.string()).default([]),
  searchKeywords: z.array(z.string()).default([]),
  achievements: z.array(z.string()).default([]),
  experienceLevel: z.enum(["entry", "mid", "senior"]).nullable().default(null),
  analysis: z.object({ provider: z.string(), model: z.string().nullable(), fallbackReason: z.string().nullable(), cacheHit: z.boolean(), counts: z.object({ experience: z.number(), projects: z.number(), education: z.number(), skills: z.number() }) }).optional(),
});

export type ResumeFacts = z.infer<typeof resumeFactsSchema>;

const languageNames = new Set(["javascript", "typescript", "python", "java", "go", "c", "c++", "c#", "ruby", "rust", "swift", "kotlin"]);
const frameworkNames = new Set(["react", "next.js", "express", "angular", "vue", "django", "spring", "flask"]);
const softSkillNames = new Set(["communication", "leadership", "teamwork", "mentoring", "problem solving", "collaboration"]);

export function extractResumeFacts(profile: CandidateProfileData, suggestions: Partial<Pick<ResumeFacts, "suggestedRoles" | "searchKeywords" | "achievements" | "experienceLevel" | "analysis">> = {}): ResumeFacts {
  const skills = profile.skills;
  const languages = skills.filter((skill) => languageNames.has(skill.toLowerCase()));
  const frameworks = skills.filter((skill) => frameworkNames.has(skill.toLowerCase()));
  const softSkills = skills.filter((skill) => softSkillNames.has(skill.toLowerCase()));
  const tools = skills.filter((skill) => !languages.includes(skill) && !frameworks.includes(skill) && !softSkills.includes(skill));
  const headline = profile.headline?.toLowerCase() ?? "";
  const seniority = /\bsenior\b/.test(headline) ? "senior"
    : /\b(junior|graduate|entry)\b/.test(headline) ? "entry" : null;
  const internships = profile.experience.filter((item) => item.kind === "internship" || /\bintern(ship)?\b/i.test(`${item.role} ${item.name}`));
  const professionalExperience = profile.experience.filter((item) => !internships.includes(item));
  const roles = [profile.headline, ...profile.experience.map((item) => item.role)].filter((role): role is string => Boolean(role?.trim()) && !/\b(b\.?tech|m\.?tech|bachelor|master|degree|university|college)\b/i.test(role ?? ""));
  return resumeFactsSchema.parse({
    professionalSummary: profile.summary,
    technicalSkills: skills.filter((skill) => !softSkills.includes(skill)),
    softSkills,
    programmingLanguages: languages,
    frameworks,
    tools,
    experience: professionalExperience.map((item) => ({ role: item.role || item.name, company: item.company })),
    internships: internships.map((item) => ({ role: item.role || item.name, company: item.company })),
    education: profile.education.map((item) => item.institution || item.degree || item.name),
    certifications: profile.certifications.map((item) => item.name),
    projects: profile.projects.map((item) => item.name),
    industries: [],
    yearsOfExperience: profile.yearsOfExperience,
    seniority,
    relevantRoles: [...new Set(roles)],
    suggestions: [],
    ...suggestions,
  });
}
