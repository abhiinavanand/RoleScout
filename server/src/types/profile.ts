import { z } from "zod";

export const profileItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).default(""),
  technologies: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  evidence: z.string().trim().max(2000).default(""),
  achievements: z.array(z.string().trim().min(1).max(500)).max(30).default([]),
});

export const experienceSchema = profileItemSchema.extend({
  company: z.string().trim().max(200).default(""),
  role: z.string().trim().max(200).default(""),
  location: z.string().trim().max(200).default(""),
  startDate: z.string().trim().max(50).default(""),
  endDate: z.string().trim().max(50).default(""),
  kind: z.enum(["professional", "internship"]).default("professional"),
  responsibilities: z.array(z.string().trim().min(1).max(500)).max(30).default([]),
});

export const projectSchema = profileItemSchema.extend({
  startDate: z.string().trim().max(50).default(""),
  endDate: z.string().trim().max(50).default(""),
  responsibilities: z.array(z.string().trim().min(1).max(500)).max(30).default([]),
});

export const educationSchema = profileItemSchema.extend({
  institution: z.string().trim().max(200).default(""),
  degree: z.string().trim().max(200).default(""),
  field: z.string().trim().max(200).default(""),
  startDate: z.string().trim().max(50).default(""),
  endDate: z.string().trim().max(50).default(""),
});

export const linkSchema = z.object({
  label: z.string().trim().min(1).max(100),
  url: z.string().url().max(500),
});

export const candidatePreferencesSchema = z.object({
  targetRoles: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  industries: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  locations: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  workModes: z.array(z.enum(["remote", "hybrid", "onsite"])).max(3).default([]),
  employmentTypes: z.array(z.enum(["full-time", "part-time", "contract", "internship"])).max(4).default([]),
  minimumSalary: z.number().nonnegative().nullable().default(null),
  salaryCurrency: z.string().trim().length(3).nullable().default(null),
  experienceLevels: z.array(z.enum(["entry", "mid", "senior"])).max(3).default([]),
  willingToRelocate: z.boolean().default(false),
  excludedCompanies: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
  excludedKeywords: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
}).default({ targetRoles: [], industries: [], locations: [], workModes: [], employmentTypes: [], minimumSalary: null, salaryCurrency: null, experienceLevels: [], willingToRelocate: false, excludedCompanies: [], excludedKeywords: [] });

export const candidateProfileSchema = z.object({
  headline: z.string().trim().max(200).nullable().default(null),
  summary: z.string().trim().max(10000).nullable().default(null),
  location: z.string().trim().max(200).nullable().default(null),
  email: z.string().email().max(320).nullable().default(null),
  phone: z.string().trim().max(50).nullable().default(null),
  yearsOfExperience: z.number().int().min(0).max(80).nullable().default(null),
  education: z.array(educationSchema).max(50).default([]),
  skills: z.array(z.string().trim().min(1).max(100)).max(200).default([]),
  experience: z.array(experienceSchema).max(100).default([]),
  projects: z.array(projectSchema).max(100).default([]),
  certifications: z.array(profileItemSchema).max(100).default([]),
  links: z.array(linkSchema).max(50).default([]),
  preferences: candidatePreferencesSchema,
});

export type CandidateProfileData = z.infer<typeof candidateProfileSchema>;
