import { describe, expect, it, vi } from "vitest";
import mammoth from "mammoth";
import { extractResumeText } from "./resume-text-extractor.js";

vi.mock("mammoth", () => ({
  default: { extractRawText: vi.fn(async () => ({ value: "Backend Engineer\r\nNode.js   PostgreSQL", messages: [] })) },
}));

describe("extractResumeText", () => {
  it("uses Mammoth's value field for DOCX text", async () => {
    const text = await extractResumeText(Buffer.from("PK"), "docx");

    expect(mammoth.extractRawText).toHaveBeenCalledOnce();
    expect(text).toBe("Backend Engineer\nNode.js PostgreSQL");
  });
});
