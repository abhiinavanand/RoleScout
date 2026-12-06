import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../config/env.js", () => ({ env: {
  RESUME_AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key", OPENAI_MODEL: "test-model",
  GEMINI_API_KEY: "test-key", GEMINI_MODEL: "test-model", RESUME_AI_TIMEOUT_MS: 1000,
  RESUME_AI_MAX_OUTPUT_TOKENS: 1000,
} }));

import { env } from "../config/env.js";
import { ConfiguredResumeParser } from "./resume-ai-parser.js";

const configured = env as { RESUME_AI_PROVIDER: "openai" | "gemini" | "none" };
const profile = JSON.stringify({ headline: "Engineer", skills: ["TypeScript"] });

describe("configured resume parser", () => {
  beforeEach(() => { configured.RESUME_AI_PROVIDER = "openai"; });

  it("validates OpenAI content and records bounded request configuration", async () => {
    const request = vi.fn(async () => Response.json({ choices: [{ message: { content: profile } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
    const result = await new ConfiguredResumeParser(request as typeof fetch).parseResume("Engineer with TypeScript");
    expect(result.skills).toEqual(["TypeScript"]);
    const [url, options] = request.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("openai.com");
    expect(JSON.parse(options.body as string).max_completion_tokens).toBe(1000);
  });

  it("uses Gemini JSON mode and validates its response", async () => {
    configured.RESUME_AI_PROVIDER = "gemini";
    const request = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: profile }] } }], usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 4 } }));
    const result = await new ConfiguredResumeParser(request as typeof fetch).parseResume("Engineer");
    expect(result.headline).toBe("Engineer");
    const [url, options] = request.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("generativelanguage.googleapis.com");
    expect(JSON.parse(options.body as string).generationConfig.responseMimeType).toBe("application/json");
  });

  it("retries a transient provider error once and rejects malformed output", async () => {
    const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(Response.json({ choices: [{ message: { content: "{}" } }] }));
    await expect(new ConfiguredResumeParser(request as typeof fetch).parseResume("Engineer")).resolves.toMatchObject({ skills: [] });
    expect(request).toHaveBeenCalledTimes(2);
    request.mockResolvedValue(Response.json({ choices: [{ message: { content: '{"skills":"wrong"}' } }] }));
    await expect(new ConfiguredResumeParser(request as typeof fetch).parseResume("Engineer")).rejects.toThrow();
  });
});
