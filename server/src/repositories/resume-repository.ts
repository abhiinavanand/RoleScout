import type { CandidateProfile, Prisma, PrismaClient, Resume, ResumeAnalysis } from "@prisma/client";
import type { CandidateProfileData } from "../types/profile.js";
import type { ResumeFacts } from "../services/resume-facts.js";
import { candidateProfileSchema } from "../types/profile.js";

const extractedFields = ["headline", "summary", "location", "email", "phone", "yearsOfExperience", "education", "skills", "experience", "projects", "certifications", "links"] as const;

export class ResumeRepository {
  constructor(private readonly database: PrismaClient) {}

  listForUser(userId: string): Promise<Resume[]> {
    return this.database.resume.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
  }

  findForUser(id: string, userId: string): Promise<Resume | null> {
    return this.database.resume.findFirst({ where: { id, userId } });
  }

  findById(id: string): Promise<Resume | null> {
    return this.database.resume.findUnique({ where: { id } });
  }

  async latestForUser(userId: string): Promise<Resume | null> {
    const successful = await this.getLatestSuccessfulAnalysis(userId);
    if (successful) return this.database.resume.findFirst({ where: { id: successful.resumeId, userId, processingStatus: "COMPLETED" } });
    const active = await this.database.resumeAnalysis.findFirst({
      where: { userId, resume: { processingStatus: "COMPLETED" } },
      orderBy: { updatedAt: "desc" },
      include: { resume: true },
    });
    return active?.resume ?? this.database.resume.findFirst({ where: { userId, processingStatus: "COMPLETED" }, orderBy: { createdAt: "desc" } });
  }

  markProcessing(id: string): Promise<Resume> {
    return this.database.resume.update({ where: { id }, data: { processingStatus: "PROCESSING", processingStartedAt: new Date(), processingErrorCode: null } });
  }

  markCompleted(id: string): Promise<Resume> {
    return this.database.resume.update({ where: { id }, data: { processingStatus: "COMPLETED", processingCompletedAt: new Date(), processingFailedAt: null, processingErrorCode: null } });
  }

  markFailed(id: string, errorCode: string): Promise<Resume> {
    return this.database.resume.update({ where: { id }, data: { processingStatus: "FAILED", processingFailedAt: new Date(), processingErrorCode: errorCode } });
  }

  updateExtractedText(id: string, extractedText: string): Promise<Resume> {
    return this.database.resume.update({ where: { id }, data: { extractedText } });
  }

  create(userId: string, input: { originalFileName: string; mimeType: string; fileSize: number; storageKey: string; extractedText: string }): Promise<Resume> {
    return this.database.resume.create({ data: { userId, ...input } });
  }

  async deleteForUser(id: string, userId: string): Promise<boolean> {
    const result = await this.database.resume.deleteMany({ where: { id, userId } });
    return result.count === 1;
  }

  getProfile(userId: string): Promise<CandidateProfile | null> {
    return this.database.candidateProfile.findUnique({ where: { userId } });
  }

  getAnalysis(userId: string, resumeId: string): Promise<ResumeAnalysis | null> {
    return this.database.resumeAnalysis.findFirst({ where: { userId, resumeId } });
  }

  getLatestSuccessfulAnalysis(userId: string): Promise<ResumeAnalysis | null> {
    return this.database.resumeAnalysis.findFirst({
      where: { userId, source: { in: ["gemini", "openai", "ai"] }, resume: { processingStatus: "COMPLETED" } },
      orderBy: { updatedAt: "desc" },
    });
  }

  async getActiveResumeId(userId: string): Promise<string | null> {
    const successful = await this.getLatestSuccessfulAnalysis(userId);
    if (successful) return successful.resumeId;
    const analysis = await this.database.resumeAnalysis.findFirst({
      where: { userId, resume: { processingStatus: "COMPLETED" } },
      orderBy: { updatedAt: "desc" },
      select: { resumeId: true },
    });
    return analysis?.resumeId ?? null;
  }

  saveAnalysis(userId: string, resumeId: string, source: "openai" | "gemini" | "ai" | "deterministic", profile: CandidateProfileData, facts: ResumeFacts): Promise<ResumeAnalysis> {
    return this.database.resumeAnalysis.upsert({
      where: { resumeId },
      create: { userId, resumeId, source, extractedProfile: profile, facts },
      update: { source, extractedProfile: profile, facts },
    });
  }

  async saveParsedAnalysis(userId: string, resumeId: string, source: "openai" | "gemini" | "ai" | "deterministic", profile: CandidateProfileData, facts: ResumeFacts): Promise<CandidateProfile> {
    return this.database.$transaction(async (transaction) => {
      const savedProfile = await mergeExtractedProfile(transaction, userId, profile);
      await transaction.resumeAnalysis.upsert({
        where: { resumeId },
        create: { userId, resumeId, source, extractedProfile: profile, facts },
        update: { source, extractedProfile: profile, facts },
      });
      return savedProfile;
    }, { isolationLevel: "Serializable" });
  }

  saveProfile(userId: string, profile: CandidateProfileData, preservePreferences = false): Promise<CandidateProfile> {
    const { preferences, ...resumeFields } = profile;
    return this.database.candidateProfile.upsert({
      where: { userId },
      create: { userId, ...profile },
      update: preservePreferences ? resumeFields : { ...profile, preferences },
    });
  }

  saveExtractedProfile(userId: string, extracted: CandidateProfileData): Promise<CandidateProfile> {
    return this.database.$transaction((transaction) => mergeExtractedProfile(transaction, userId, extracted), { isolationLevel: "Serializable" });
  }
}

async function mergeExtractedProfile(transaction: Prisma.TransactionClient, userId: string, extracted: CandidateProfileData): Promise<CandidateProfile> {
  const current = await transaction.candidateProfile.findUnique({ where: { userId } });
  if (!current) return transaction.candidateProfile.create({ data: { userId, ...extracted } });
  const previousAnalysis = await transaction.resumeAnalysis.findFirst({
    where: { userId, source: { in: ["gemini", "openai", "ai"] }, resume: { processingStatus: "COMPLETED" } },
    orderBy: { updatedAt: "desc" },
  }) ?? await transaction.resumeAnalysis.findFirst({ where: { userId }, orderBy: { updatedAt: "desc" } });
  const baseline = previousAnalysis ? candidateProfileSchema.safeParse(previousAnalysis.extractedProfile) : null;
  const currentData = candidateProfileSchema.parse(current);
  const merged = { ...extracted, preferences: currentData.preferences };
  for (const field of extractedFields) {
    if (!baseline?.success || JSON.stringify(currentData[field]) !== JSON.stringify(baseline.data[field])) {
      Object.assign(merged, { [field]: currentData[field] });
    }
  }
  return transaction.candidateProfile.update({ where: { userId }, data: merged });
}
