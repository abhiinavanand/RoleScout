import { randomBytes } from "node:crypto";
import { z } from "zod";
import { AppError } from "../utils/errors.js";

export type EmailAttachment = { fileName: string; mimeType: "application/pdf" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"; contents: Buffer };
export type SendEmailInput = { from: string; to: string; subject: string; body: string; coverLetter: string; attachment?: EmailAttachment };

function cleanHeader(value: string): string { return value.replace(/[\r\n]/g, " ").trim(); }
function encodedHeader(value: string): string { return `=?UTF-8?B?${Buffer.from(cleanHeader(value)).toString("base64")}?=`; }
function mimeBase64(contents: Buffer): string { return contents.toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? ""; }

export function createGmailRawMessage(input: SendEmailInput): string {
  const from = z.email().parse(input.from);
  const to = z.email().parse(input.to);
  const boundary = `rolescout_${randomBytes(12).toString("hex")}`;
  const text = `${input.body.trim()}\r\n\r\nCover letter:\r\n${input.coverLetter.trim()}`;
  const lines = [
    `From: <${from}>`, `To: <${to}>`, `Subject: ${encodedHeader(input.subject)}`,
    "MIME-Version: 1.0", `Content-Type: multipart/mixed; boundary="${boundary}"`, "",
    `--${boundary}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "",
    mimeBase64(Buffer.from(text, "utf8")),
  ];
  if (input.attachment) {
    const fileName = cleanHeader(input.attachment.fileName).replace(/[^\w.()-]/g, "_").slice(0, 150);
    lines.push(`--${boundary}`, `Content-Type: ${input.attachment.mimeType}; name="${fileName}"`, "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename="${fileName}"`, "", mimeBase64(input.attachment.contents));
  }
  lines.push(`--${boundary}--`, "");
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

export class GmailSendProvider {
  constructor(private readonly request: typeof fetch = fetch) {}

  async send(accessToken: string, input: SendEmailInput): Promise<string> {
    const raw = createGmailRawMessage(input);
    const response = await this.request("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ raw }), signal: AbortSignal.timeout(20000) });
    if (response.status === 401) throw new AppError(422, "GMAIL_RECONNECT_REQUIRED", "Gmail authorization is unavailable. Reconnect in Settings.");
    if (response.status === 403) {
      const error: unknown = await response.json().catch(() => null);
      const parsed = z.object({ error: z.object({ status: z.string().optional(), errors: z.array(z.object({ reason: z.string() })).optional() }) }).safeParse(error);
      const reasons = parsed.success ? [parsed.data.error.status, ...(parsed.data.error.errors?.map((item) => item.reason) ?? [])] : [];
      if (reasons.some((reason) => /quota|rateLimit|RESOURCE_EXHAUSTED/i.test(reason ?? ""))) throw new AppError(429, "GMAIL_QUOTA", "Gmail send quota was reached. No retry was attempted.");
      throw new AppError(422, "GMAIL_RECONNECT_REQUIRED", "Gmail authorization is unavailable. Reconnect in Settings.");
    }
    if (response.status === 429) throw new AppError(429, "GMAIL_QUOTA", "Gmail send quota was reached. No retry was attempted.");
    if (!response.ok) throw new AppError(502, "GMAIL_SEND_UNCERTAIN", "Gmail did not confirm this message. Check your Sent folder before trying again.");
    const result = z.object({ id: z.string().min(1) }).parse(await response.json());
    return result.id;
  }
}
