import type { PrismaClient } from "@prisma/client";
import { Prisma } from "@prisma/client";

export class EmailApplicationRepository {
  constructor(private readonly database: PrismaClient) {}

  getVerifiedRecipient(jobId: string) {
    return this.database.verifiedApplicationEmail.findUnique({ where: { jobId } });
  }

  findDraft(userId: string, jobId: string) {
    return this.database.emailApplicationDraft.findUnique({ where: { userId_jobId: { userId, jobId } } });
  }

  async markStaleUnknown(userId: string, jobId: string): Promise<void> {
    await this.database.emailApplicationDraft.updateMany({ where: { userId, jobId, status: "SENDING", sendClaimedAt: { lt: new Date(Date.now() - 5 * 60_000) } }, data: { status: "UNKNOWN" } });
  }

  async saveDraft(userId: string, jobId: string, input: { recipientEmail: string; subject: string; emailBody: string; coverLetter: string; resumeId: string | null }) {
    return this.database.$transaction(async (transaction) => {
      const existing = await transaction.emailApplicationDraft.findUnique({ where: { userId_jobId: { userId, jobId } } });
      if (existing && existing.status !== "DRAFT") return existing;
      return transaction.emailApplicationDraft.upsert({ where: { userId_jobId: { userId, jobId } }, create: { userId, jobId, ...input }, update: input });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async claimSend(userId: string, draftId: string, attemptId: string) {
    const result = await this.database.emailApplicationDraft.updateMany({ where: { id: draftId, userId, status: "DRAFT" }, data: { status: "SENDING", sendAttemptId: attemptId, sendClaimedAt: new Date() } });
    return result.count === 1;
  }

  async markUnknown(userId: string, draftId: string, attemptId: string) {
    await this.database.emailApplicationDraft.updateMany({ where: { id: draftId, userId, status: "SENDING", sendAttemptId: attemptId }, data: { status: "UNKNOWN" } });
  }

  async releaseClaim(userId: string, draftId: string, attemptId: string) {
    await this.database.emailApplicationDraft.updateMany({ where: { id: draftId, userId, status: "SENDING", sendAttemptId: attemptId }, data: { status: "DRAFT", sendAttemptId: null, sendClaimedAt: null } });
  }

  async finishSend(userId: string, draftId: string, attemptId: string, messageId: string) {
    return this.database.$transaction(async (transaction) => {
      const draft = await transaction.emailApplicationDraft.findFirst({ where: { id: draftId, userId, status: "SENDING", sendAttemptId: attemptId } });
      if (!draft) return null;
      const sentAt = new Date();
      const updated = await transaction.emailApplicationDraft.update({ where: { id: draftId }, data: { status: "SENT", gmailMessageId: messageId, sentAt } });
      await transaction.application.upsert({ where: { userId_jobId: { userId, jobId: draft.jobId } }, create: { userId, jobId: draft.jobId, status: "APPLIED", appliedAt: sentAt }, update: { status: "APPLIED", appliedAt: sentAt } });
      return updated;
    });
  }
}
