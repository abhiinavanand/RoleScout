import type { Resume, ResumeAnalysis } from "@prisma/client";
import { z } from "zod";
import { env } from "../config/env.js";
import { prisma } from "../config/database.js";
import { AppError } from "../utils/errors.js";
import { candidateProfileSchema, type CandidateProfileData } from "../types/profile.js";
import { extractResumeText, type ResumeFormat } from "./resume-text-extractor.js";
import { parseResumeDeterministically } from "./resume-fallback-parser.js";
import { normalizeSkills } from "./skill-normalizer.js";
import { ConfiguredResumeParser, type ResumeParserProvider } from "./resume-ai-parser.js";
import { LocalStorageProvider, type StorageProvider } from "./storage-provider.js";
import { ResumeRepository } from "../repositories/resume-repository.js";
import { extractResumeFacts, type ResumeFacts } from "./resume-facts.js";

const MIME_TYPES = new Map<string, ResumeFormat>([["application/pdf", "pdf"], ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"]]);

interface ResumeStore {
  create(userId: string, input: { originalFileName: string; mimeType: string; fileSize: number; storageKey: string; extractedText: string }): Promise<Resume>;
  latestForUser(userId: string): Promise<Resume | null>;
  getLatestSuccessfulAnalysis(userId: string): Promise<ResumeAnalysis | null>;
  findForUser(id: string, userId: string): Promise<Resume | null>;
  deleteForUser(id: string, userId: string): Promise<boolean>;
  saveProfile(userId: string, profile: CandidateProfileData, preservePreferences?: boolean): Promise<unknown>;
  saveParsedAnalysis(userId: string, resumeId: string, source: "openai" | "gemini" | "ai" | "deterministic", profile: CandidateProfileData, facts: ResumeFacts): Promise<unknown>;
  markProcessing(id: string): Promise<Resume>;
  markCompleted(id: string): Promise<Resume>;
  markFailed(id: string, errorCode: string): Promise<Resume>;
  findById(id: string): Promise<Resume | null>;
  updateExtractedText(id: string, extractedText: string): Promise<Resume>;
}

export class ResumeService {
  constructor(
    private readonly repository: ResumeStore = new ResumeRepository(prisma),
    private readonly storage: StorageProvider = new LocalStorageProvider(),
    private readonly aiParser: ResumeParserProvider = new ConfiguredResumeParser(),
    private readonly textExtractor: typeof extractResumeText = extractResumeText,
  ) {}

  async upload(userId: string, file: Express.Multer.File): Promise<{ resume: Resume; profile: CandidateProfileData }> {
    const resume = await this.uploadPending(userId, file);
    const profile = await this.process(resume.id);
    return { resume, profile };
  }

  async uploadPending(userId: string, file: Express.Multer.File): Promise<Resume> {
    const format = this.validateFile(file);
    const storageKey = await this.storage.save(file.buffer, format);
    try {
      const resume = await this.repository.create(userId, {
        originalFileName: sanitizeFileName(file.originalname),
        mimeType: file.mimetype,
        fileSize: file.size,
        storageKey,
        extractedText: "",
      });
      return resume;
    } catch (error) {
      await this.storage.remove(storageKey);
      throw error;
    }
  }

  async process(resumeId: string): Promise<CandidateProfileData> {
    const resume = await this.repository.findById(resumeId);
    if (!resume) throw new AppError(404, "RESUME_NOT_FOUND", "Resume not found.");
    await this.repository.markProcessing(resumeId);
    const format = resume.mimeType === "application/pdf" ? "pdf" : "docx";
    const extractedText = await this.textExtractor(await this.storage.read(resume.storageKey), format);
    const { profile, source, suggestions } = await this.parse(extractedText);
    await this.repository.updateExtractedText(resumeId, extractedText);
    if (source === "deterministic" && await this.repository.getLatestSuccessfulAnalysis(resume.userId)) {
      throw new AppError(422, "AI_ANALYSIS_FAILED", "AI analysis failed. The previous successful resume analysis and matching profile were preserved.");
    }
    await this.repository.saveParsedAnalysis(resume.userId, resume.id, source, profile, extractResumeFacts(profile, suggestions));
    await this.repository.markCompleted(resumeId);
    return profile;
  }

  async reparse(userId: string, options: { force?: boolean } = {}): Promise<CandidateProfileData> {
    const resume = await this.repository.latestForUser(userId);
    if (!resume) throw new AppError(404, "RESUME_NOT_FOUND", "Upload a resume before reparsing your profile.");
    const { profile, source, suggestions } = await this.parse(resume.extractedText, options);
    if (source === "deterministic" && await this.repository.getLatestSuccessfulAnalysis(userId)) {
      throw new AppError(422, "AI_ANALYSIS_FAILED", "AI reanalysis failed. The previous successful analysis and your profile corrections were preserved.");
    }
    await this.repository.saveParsedAnalysis(userId, resume.id, source, profile, extractResumeFacts(profile, suggestions));
    return profile;
  }

  async delete(userId: string, resumeId: string): Promise<void> {
    const resume = await this.repository.findForUser(resumeId, userId);
    if (!resume) throw new AppError(404, "RESUME_NOT_FOUND", "Resume not found.");
    const deleted = await this.repository.deleteForUser(resumeId, userId);
    if (!deleted) throw new AppError(404, "RESUME_NOT_FOUND", "Resume not found.");
    await this.storage.remove(resume.storageKey);
  }

  private async parse(text: string, options: { force?: boolean } = {}): Promise<{ profile: CandidateProfileData; source: "openai" | "gemini" | "ai" | "deterministic"; suggestions?: Partial<Pick<ResumeFacts, "suggestedRoles" | "searchKeywords" | "achievements" | "experienceLevel" | "analysis">> }> {
    try {
      const parsed = await this.aiParser.parseResume(text, options);
      const profile = candidateProfileSchema.parse({ ...parsed, skills: normalizeSkills(parsed.skills), preferences: {} });
      return {
        profile,
        source: parsed.analysisMethod ?? "ai",
        suggestions: { suggestedRoles: parsed.suggestedRoles, searchKeywords: parsed.searchKeywords, achievements: parsed.achievements, experienceLevel: parsed.experienceLevel, analysis: { provider: parsed.analysisMethod ?? "ai", model: parsed.analysisModel ?? null, fallbackReason: null, cacheHit: parsed.cacheHit ?? false, counts: { experience: profile.experience.length, projects: profile.projects.length, education: profile.education.length, skills: profile.skills.length } } },
      };
    } catch (error) {
      const fallbackReason = error instanceof z.ZodError ? "AI response failed validation."
        : error instanceof SyntaxError ? "AI response was not valid JSON."
          : error instanceof Error && /^AI provider returned \d{3}/.test(error.message) ? error.message
            : error instanceof Error && /not configured|daily request limit/i.test(error.message) ? error.message
              : "AI provider request failed.";
      console.warn(JSON.stringify({ event: "resume_ai_fallback", reason: fallbackReason,
        validationPaths: error instanceof z.ZodError ? error.issues.map((issue) => issue.path.join(".")).slice(0, 20) : undefined }));
      const profile = parseResumeDeterministically(text);
      return { profile, source: "deterministic", suggestions: { analysis: { provider: "deterministic", model: env.RESUME_AI_PROVIDER === "none" ? null : env.RESUME_AI_PROVIDER === "gemini" ? env.GEMINI_MODEL : env.OPENAI_MODEL, fallbackReason, cacheHit: false, counts: { experience: profile.experience.length, projects: profile.projects.length, education: profile.education.length, skills: profile.skills.length } } } };
    }
  }

  private validateFile(file: Express.Multer.File): ResumeFormat {
    if (!file) throw new AppError(400, "RESUME_REQUIRED", "A PDF or DOCX resume is required.");
    const extension = file.originalname.toLowerCase().split(".").pop();
    const format = MIME_TYPES.get(file.mimetype);
    if (!format || extension !== format) throw new AppError(400, "UNSUPPORTED_RESUME", "Only valid PDF and DOCX resumes are supported.");
    if (format === "pdf" && file.buffer.subarray(0, 5).toString() !== "%PDF-") throw new AppError(400, "INVALID_RESUME_FILE", "The uploaded file is not a valid PDF.");
    if (format === "docx" && file.buffer.subarray(0, 2).toString() !== "PK") throw new AppError(400, "INVALID_RESUME_FILE", "The uploaded file is not a valid DOCX.");
    return format;
  }
}

function sanitizeFileName(fileName: string): string {
  return fileName.replace(/[/\\]/g, "_").replace(/[^\w.-]/g, "_").replace(/^\.+/, "").slice(0, 255) || "resume";
}
