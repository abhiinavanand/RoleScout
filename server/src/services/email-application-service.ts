import { randomUUID } from "node:crypto";
import type { CandidateProfileData, } from "../types/profile.js";
import { candidateProfileSchema } from "../types/profile.js";
import { prisma } from "../config/database.js";
import { AppError } from "../utils/errors.js";
import { EmailApplicationRepository } from "../repositories/email-application-repository.js";
import { ConfiguredResumeParser } from "./resume-ai-parser.js";
import { GmailSendProvider } from "./gmail-send-provider.js";
import { GoogleOAuthService } from "./google-oauth-service.js";
import { LocalStorageProvider } from "./storage-provider.js";

export type VerifiedFact = { id: string; text: string };

export function verifiedApplicationFacts(profile: CandidateProfileData): VerifiedFact[] {
  const facts: VerifiedFact[] = [];
  profile.experience.forEach((item, index) => {
    if (!item.role || !item.company || !item.evidence) return;
    facts.push({ id: `experience:${index}`, text: `I worked as ${item.role} at ${item.company}.` });
  });
  profile.projects.forEach((item, index) => {
    if (!item.name || !item.evidence) return;
    const technologyText = item.technologies.length ? ` using ${item.technologies.slice(0, 4).join(", ")}` : "";
    facts.push({ id: `project:${index}`, text: `I built ${item.name}${technologyText}.` });
  });
  profile.education.forEach((item, index) => {
    if (!item.degree || !item.institution || !item.evidence) return;
    facts.push({ id: `education:${index}`, text: `My education includes ${item.degree} at ${item.institution}.` });
  });
  if (profile.skills.length) facts.push({ id: "skills", text: `My reviewed profile lists ${profile.skills.slice(0, 5).join(", ")} among my skills.` });
  return facts;
}

export class EmailApplicationService {
  constructor(
    private readonly repository = new EmailApplicationRepository(prisma),
    private readonly ai = new ConfiguredResumeParser(),
    private readonly gmail = new GmailSendProvider(),
    private readonly oauth = new GoogleOAuthService(),
    private readonly storage = new LocalStorageProvider(),
  ) {}

  async getForJob(userId: string, jobId: string) {
    await this.repository.markStaleUnknown(userId, jobId);
    const [recipient, draft] = await Promise.all([this.repository.getVerifiedRecipient(jobId), this.repository.findDraft(userId, jobId)]);
    return { supported: Boolean(recipient), recipientEmail: recipient?.email ?? null, draft };
  }

  async generate(userId: string, jobId: string, resumeId: string | null) {
    const [job, recipient, analysis, resume, storedProfile] = await Promise.all([
      prisma.job.findUnique({ where: { id: jobId } }),
      this.repository.getVerifiedRecipient(jobId),
      prisma.resumeAnalysis.findFirst({ where: { userId, ...(resumeId ? { resumeId } : {}) }, orderBy: { updatedAt: "desc" } }),
      resumeId ? prisma.resume.findFirst({ where: { id: resumeId, userId, processingStatus: "COMPLETED" } }) : Promise.resolve(null),
      prisma.candidateProfile.findUnique({ where: { userId } }),
    ]);
    if (!job) throw new AppError(404, "JOB_NOT_FOUND", "Job not found.");
    if (!recipient) throw new AppError(422, "EMAIL_APPLICATION_UNSUPPORTED", "No verified employer email is available. Use the external application link.");
    const tracked = await prisma.application.findUnique({ where: { userId_jobId: { userId, jobId } } });
    if (tracked && tracked.status !== "SAVED") throw new AppError(409, "APPLICATION_ALREADY_SUBMITTED", "This application is already marked as submitted.");
    if (resumeId && !resume) throw new AppError(404, "RESUME_NOT_FOUND", "Selected resume was not found.");
    if (!analysis) throw new AppError(422, "RESUME_ANALYSIS_REQUIRED", "Analyze a resume before preparing an email application.");
    if (!storedProfile) throw new AppError(422, "PROFILE_INCOMPLETE", "Review your profile before preparing an email application.");
    const existing = await this.repository.findDraft(userId, jobId);
    if (existing && existing.status !== "DRAFT") throw new AppError(409, "EMAIL_ALREADY_IN_PROGRESS", "This email application cannot be regenerated.");
    // The analysis identifies the selected resume; reviewed profile edits are the current facts.
    const profile = candidateProfileSchema.parse(storedProfile);
    const facts = verifiedApplicationFacts(profile);
    if (!facts.length) throw new AppError(422, "VERIFIED_FACTS_REQUIRED", "No verified resume facts are available for this draft.");
    const plan = await this.ai.planApplication(job.title, job.companyName, job.description, facts);
    const selected = plan.selectedFactIds.map((id) => facts.find((fact) => fact.id === id)!).filter(Boolean).slice(0, 4);
    const selectedFacts = selected.length ? selected : facts.slice(0, 3);
    const greeting = `I am applying for the ${job.title} role at ${job.companyName}.`;
    const emailBody = `Dear Hiring Team,\n\n${greeting}\n\n${selectedFacts.slice(0, 2).map((fact) => fact.text).join(" ")}\n\nI would welcome the opportunity to discuss the role.\n\nBest regards,\n[Your name]`;
    const coverLetter = `Dear Hiring Team,\n\n${greeting}\n\n${selectedFacts.map((fact) => fact.text).join(" ")}\n\nThank you for considering my application.\n\nSincerely,\n[Your name]`;
    return this.repository.saveDraft(userId, jobId, { recipientEmail: recipient.email, subject: `Application for ${job.title} at ${job.companyName}`, emailBody, coverLetter, resumeId });
  }

  async update(userId: string, jobId: string, input: { subject: string; emailBody: string; coverLetter: string; resumeId: string | null }) {
    const existing = await this.repository.findDraft(userId, jobId);
    if (!existing) throw new AppError(404, "EMAIL_DRAFT_NOT_FOUND", "Prepare a draft first.");
    if (existing.status !== "DRAFT") throw new AppError(409, "EMAIL_DRAFT_LOCKED", "This draft can no longer be edited.");
    if (input.resumeId !== existing.resumeId) throw new AppError(409, "RESUME_CHANGE_REQUIRES_REGENERATION", "Regenerate the draft for the selected resume.");
    if (input.resumeId && !await prisma.resume.findFirst({ where: { id: input.resumeId, userId, processingStatus: "COMPLETED" } })) throw new AppError(404, "RESUME_NOT_FOUND", "Selected resume was not found.");
    return this.repository.saveDraft(userId, jobId, { ...input, recipientEmail: existing.recipientEmail });
  }

  async send(userId: string, jobId: string, input: { confirmed: true; recipientEmail: string }) {
    const draft = await this.repository.findDraft(userId, jobId);
    if (!draft) throw new AppError(404, "EMAIL_DRAFT_NOT_FOUND", "Prepare a draft first.");
    if (draft.status !== "DRAFT") throw new AppError(409, "EMAIL_ALREADY_IN_PROGRESS", "This email application was already sent or is awaiting review.");
    const recipient = await this.repository.getVerifiedRecipient(jobId);
    if (!recipient || recipient.email !== draft.recipientEmail || recipient.email !== input.recipientEmail) throw new AppError(409, "EMAIL_RECIPIENT_CHANGED", "The verified recipient changed. Review the draft again.");
    const tracked = await prisma.application.findUnique({ where: { userId_jobId: { userId, jobId } } });
    if (tracked && tracked.status !== "SAVED") throw new AppError(409, "APPLICATION_ALREADY_SUBMITTED", "This application is already marked as submitted.");
    const resume = draft.resumeId ? await prisma.resume.findFirst({ where: { id: draft.resumeId, userId, processingStatus: "COMPLETED" } }) : null;
    if (draft.resumeId && !resume) throw new AppError(409, "RESUME_UNAVAILABLE", "The selected resume is no longer available.");
    const connection = await prisma.gmailConnection.findUnique({ where: { userId } });
    if (!connection) throw new AppError(422, "GMAIL_NOT_CONNECTED", "Connect Gmail in Settings before sending.");
    const accessToken = await this.oauth.accessToken(userId);
    const attemptId = randomUUID();
    if (!await this.repository.claimSend(userId, draft.id, attemptId)) throw new AppError(409, "EMAIL_ALREADY_IN_PROGRESS", "This email application was already submitted.");
    try {
      const attachment = resume ? { fileName: resume.originalFileName, mimeType: resume.mimeType as "application/pdf" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document", contents: await this.storage.read(resume.storageKey) } : undefined;
      const messageId = await this.gmail.send(accessToken, { from: connection.email, to: recipient.email, subject: draft.subject, body: draft.emailBody, coverLetter: draft.coverLetter, attachment });
      const saved = await this.repository.finishSend(userId, draft.id, attemptId, messageId);
      if (!saved) throw new AppError(500, "EMAIL_RECORD_FAILED", "Gmail sent the message, but tracking needs manual review.");
      return saved;
    } catch (error) {
      if (error instanceof AppError && ["GMAIL_RECONNECT_REQUIRED", "GMAIL_QUOTA"].includes(error.code)) {
        if (error.code === "GMAIL_RECONNECT_REQUIRED") await prisma.gmailConnection.deleteMany({ where: { userId } });
        await this.repository.releaseClaim(userId, draft.id, attemptId);
      }
      else await this.repository.markUnknown(userId, draft.id, attemptId);
      throw error;
    }
  }
}
