import { describe, expect, it, vi } from "vitest";
import type { EmailApplicationRepository } from "../repositories/email-application-repository.js";
import type { ConfiguredResumeParser } from "./resume-ai-parser.js";
import type { GmailSendProvider } from "./gmail-send-provider.js";
import type { GoogleOAuthService } from "./google-oauth-service.js";
import type { LocalStorageProvider } from "./storage-provider.js";
import { prisma } from "../config/database.js";

vi.mock("../config/database.js", () => ({ prisma: {
  gmailConnection: { findUnique: vi.fn(async () => ({ email: "sender@example.com" })), deleteMany: vi.fn() },
  resume: { findFirst: vi.fn() }, resumeAnalysis: { findFirst: vi.fn() }, candidateProfile: { findUnique: vi.fn() },
  job: { findUnique: vi.fn() }, application: { findUnique: vi.fn(async () => null) },
} }));
import { EmailApplicationService, verifiedApplicationFacts } from "./email-application-service.js";
import { candidateProfileSchema } from "../types/profile.js";

function dependencies(sendResult: () => Promise<string>) {
  const draft = { id: "draft-1", userId: "user-1", jobId: "job-1", recipientEmail: "jobs@example.org", subject: "Application", emailBody: "Hello", coverLetter: "Dear team", resumeId: null, status: "DRAFT" as "DRAFT" | "SENDING" | "SENT" | "UNKNOWN" };
  const repository = {
    findDraft: vi.fn(async () => draft),
    getVerifiedRecipient: vi.fn(async () => ({ email: "jobs@example.org" })),
    claimSend: vi.fn(async () => { if (draft.status !== "DRAFT") return false; draft.status = "SENDING"; return true; }),
    finishSend: vi.fn(async () => { draft.status = "SENT"; return draft; }),
    markUnknown: vi.fn(async () => { draft.status = "UNKNOWN"; }),
    releaseClaim: vi.fn(async () => { draft.status = "DRAFT"; }),
  };
  const gmail = { send: vi.fn(sendResult) };
  const oauth = { accessToken: vi.fn(async () => "access-token") };
  const service = new EmailApplicationService(repository as unknown as EmailApplicationRepository, {} as ConfiguredResumeParser, gmail as unknown as GmailSendProvider, oauth as unknown as GoogleOAuthService, {} as LocalStorageProvider);
  return { draft, repository, gmail, service };
}

describe("email application safeguards", () => {
  it("uses only evidenced resume experience and projects", () => {
    const profile = candidateProfileSchema.parse({ skills: ["TypeScript"], experience: [{ name: "Intern", role: "Intern", company: "Acme", evidence: "Acme Intern" }, { name: "Invented", role: "Invented", company: "Example" }], projects: [{ name: "Tracker", evidence: "Tracker", technologies: ["React"] }, { name: "Unsupported" }] });
    expect(verifiedApplicationFacts(profile).map((fact) => fact.id)).toEqual(["experience:0", "project:0", "skills"]);
  });
  it("generates a draft from reviewed corrections instead of stale extraction", async () => {
    const corrected = candidateProfileSchema.parse({ skills: ["Python"], experience: [
      { name: "Backend Intern", role: "Backend Intern", company: "Corrected Co", evidence: "Backend Intern, Corrected Co" },
    ] });
    const now = new Date();
    vi.mocked(prisma.job.findUnique).mockResolvedValue({ id: "job-1", externalId: "job-1", source: "test", title: "Backend Engineer",
      companyName: "Hiring Co", companyUrl: null, jobUrl: "https://example.test/job", location: null,
      employmentType: null, workplaceType: null, description: "Python", salaryMin: null, salaryMax: null,
      salaryCurrency: null, salaryPeriod: null, postedAt: null, expiresAt: null, sourceUrl: null, rawData: null,
      createdAt: now, updatedAt: now });
    vi.mocked(prisma.resumeAnalysis.findFirst).mockResolvedValue({ id: "analysis-1", userId: "user-1", resumeId: "resume-1",
      source: "gemini", extractedProfile: candidateProfileSchema.parse({ skills: ["Java"], experience: [
        { name: "Old Role", role: "Old Role", company: "Old Co", evidence: "Old Role" },
      ] }), facts: {}, createdAt: now, updatedAt: now });
    vi.mocked(prisma.candidateProfile.findUnique).mockResolvedValue({ id: "profile-1", userId: "user-1", ...corrected,
      createdAt: now, updatedAt: now });
    const repository = { getVerifiedRecipient: vi.fn(async () => ({ email: "jobs@example.org" })), findDraft: vi.fn(async () => null), saveDraft: vi.fn(async (_userId: string, _jobId: string, draft: { emailBody: string; coverLetter: string }) => draft) };
    const ai = { planApplication: vi.fn(async () => ({ selectedFactIds: ["experience:0", "skills"] })) };
    const service = new EmailApplicationService(repository as unknown as EmailApplicationRepository, ai as unknown as ConfiguredResumeParser);
    const draft = await service.generate("user-1", "job-1", null);
    expect(draft.emailBody).toContain("Backend Intern at Corrected Co");
    expect(draft.coverLetter).toContain("Python");
    expect(draft.coverLetter).not.toMatch(/Old Role|Old Co|Java/);
    expect(draft.coverLetter).toContain("reviewed profile");
  });
  it("sends once, records the result and blocks duplicate attempts", async () => {
    const { service, gmail, repository } = dependencies(async () => "message-1");
    await expect(service.send("user-1", "job-1", { confirmed: true, recipientEmail: "jobs@example.org" })).resolves.toMatchObject({ status: "SENT" });
    await expect(service.send("user-1", "job-1", { confirmed: true, recipientEmail: "jobs@example.org" })).rejects.toMatchObject({ code: "EMAIL_ALREADY_IN_PROGRESS" });
    expect(gmail.send).toHaveBeenCalledTimes(1);
    expect(repository.finishSend).toHaveBeenCalledWith("user-1", "draft-1", expect.any(String), "message-1");
  });
  it("locks an uncertain send and refuses a changed recipient", async () => {
    const { service, repository, gmail } = dependencies(async () => { throw new Error("network timeout"); });
    await expect(service.send("user-1", "job-1", { confirmed: true, recipientEmail: "other@example.org" })).rejects.toMatchObject({ code: "EMAIL_RECIPIENT_CHANGED" });
    expect(gmail.send).not.toHaveBeenCalled();
    await expect(service.send("user-1", "job-1", { confirmed: true, recipientEmail: "jobs@example.org" })).rejects.toThrow("network timeout");
    expect(repository.markUnknown).toHaveBeenCalledTimes(1);
    await expect(service.send("user-1", "job-1", { confirmed: true, recipientEmail: "jobs@example.org" })).rejects.toMatchObject({ code: "EMAIL_ALREADY_IN_PROGRESS" });
  });
});
