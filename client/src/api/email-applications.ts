import { apiRequest } from "./client";

export type EmailApplicationDraft = { id: string; jobId: string; recipientEmail: string; subject: string; emailBody: string; coverLetter: string; resumeId: string | null; status: "DRAFT" | "SENDING" | "SENT" | "UNKNOWN"; gmailMessageId: string | null; sentAt: string | null };
export type EmailApplicationState = { supported: boolean; recipientEmail: string | null; draft: EmailApplicationDraft | null };
export const getEmailApplication = (jobId: string) => apiRequest<EmailApplicationState>(`/email-applications/${jobId}`);
export const generateEmailApplication = (jobId: string, resumeId: string | null) => apiRequest<{ draft: EmailApplicationDraft }>(`/email-applications/${jobId}/generate`, { method: "POST", body: JSON.stringify({ resumeId }) });
export const updateEmailApplication = (jobId: string, input: Pick<EmailApplicationDraft, "subject" | "emailBody" | "coverLetter" | "resumeId">) => apiRequest<{ draft: EmailApplicationDraft }>(`/email-applications/${jobId}`, { method: "PUT", body: JSON.stringify(input) });
export const sendEmailApplication = (jobId: string, recipientEmail: string) => apiRequest<{ draft: EmailApplicationDraft }>(`/email-applications/${jobId}/send`, { method: "POST", body: JSON.stringify({ confirmed: true, recipientEmail }) });
