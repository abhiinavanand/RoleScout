import { describe, expect, it, vi } from "vitest";
import { createGmailRawMessage, GmailSendProvider } from "./gmail-send-provider.js";

describe("Gmail send provider", () => {
  const message = { from: "sender@example.com", to: "jobs@example.org", subject: "Engineer application", body: "Hello", coverLetter: "My cover letter" };
  it("builds an addressed MIME message with optional resume attachment", () => {
    const raw = createGmailRawMessage({ ...message, attachment: { fileName: "resume.pdf", mimeType: "application/pdf", contents: Buffer.from("%PDF-test") } });
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    expect(decoded).toContain("To: <jobs@example.org>");
    expect(decoded).toContain('filename="resume.pdf"');
    expect(decoded).toContain(Buffer.from("%PDF-test").toString("base64"));
  });
  it("records only a confirmed message ID and never retries quota failures", async () => {
    const request = vi.fn(async () => Response.json({ id: "gmail-message-1" }));
    expect(await new GmailSendProvider(request as typeof fetch).send("access-token", message)).toBe("gmail-message-1");
    const [url, options] = request.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/users/me/messages/send");
    expect(JSON.parse(options.body as string).raw).toBeTruthy();
    const quota = vi.fn(async () => new Response(null, { status: 429 }));
    await expect(new GmailSendProvider(quota as typeof fetch).send("access-token", message)).rejects.toMatchObject({ code: "GMAIL_QUOTA" });
    expect(quota).toHaveBeenCalledTimes(1);
    const forbiddenQuota = vi.fn(async () => Response.json({ error: { errors: [{ reason: "userRateLimitExceeded" }] } }, { status: 403 }));
    await expect(new GmailSendProvider(forbiddenQuota as typeof fetch).send("access-token", message)).rejects.toMatchObject({ code: "GMAIL_QUOTA" });
  });
});
