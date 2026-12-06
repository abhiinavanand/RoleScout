import type { CandidateProfile, Job } from "@prisma/client";
import { candidateProfileSchema } from "../types/profile.js";
import { calculateMatch } from "../modules/matching/matching.engine.js";
import { AppError } from "../utils/errors.js";

export type ApplicationMaterials = { coverLetter: string; tailoredSummary: string; reviewNotes: string[] };

export class ApplicationMaterialsService {
  constructor(
    private readonly profiles: { getProfile(userId: string): Promise<CandidateProfile | null> },
    private readonly jobs: { findById(jobId: string): Promise<Job | null> },
  ) {}

  async generate(userId: string, jobId: string): Promise<ApplicationMaterials> {
    const [storedProfile, job] = await Promise.all([this.profiles.getProfile(userId), this.jobs.findById(jobId)]);
    if (!job) throw new AppError(404, "JOB_NOT_FOUND", "Job not found.");
    if (!storedProfile) throw new AppError(422, "PROFILE_INCOMPLETE", "Complete your profile before preparing application materials.");
    const profile = candidateProfileSchema.parse(storedProfile);
    if (!profile.headline && profile.skills.length === 0 && profile.experience.length === 0) {
      throw new AppError(422, "PROFILE_INCOMPLETE", "Add your experience or skills before preparing application materials.");
    }
    const match = calculateMatch(profile, job);
    const matchedSkills = match.breakdown.skills.matched.slice(0, 5);
    const skillsSentence = matchedSkills.length > 0 ? `My background includes ${matchedSkills.join(", ")}.` : "I would welcome the chance to discuss how my experience fits this role.";
    const evidence = profile.experience.find((item) => item.role || item.name);
    const experienceSentence = evidence ? `My experience includes ${evidence.role || evidence.name}${evidence.company ? ` at ${evidence.company}` : ""}.` : "";
    const tailoredSummary = [profile.headline, profile.summary, matchedSkills.length ? `Relevant skills: ${matchedSkills.join(", ")}.` : ""].filter(Boolean).join(" ").slice(0, 2000);
    const coverLetter = `Dear Hiring Team,\n\nI am interested in the ${job.title} role at ${job.companyName}. ${skillsSentence} ${experienceSentence}\n\nI would appreciate the opportunity to discuss the role and my qualifications.\n\nSincerely,\n[Your name]`;
    const reviewNotes = ["Review every statement and personalize this draft before sending.", ...match.breakdown.skills.missing.slice(0, 5).map((skill) => `If you have ${skill} experience, add a specific example to your resume.`)];
    return { coverLetter, tailoredSummary, reviewNotes };
  }
}
