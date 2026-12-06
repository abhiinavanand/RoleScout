import { beforeEach, describe, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => new Map<string, unknown>());
const reserve = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../config/env.js", () => ({ env: {
  RESUME_AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key", OPENAI_MODEL: "test-model",
  GEMINI_API_KEY: undefined, GEMINI_MODEL: "test-model", RESUME_AI_TIMEOUT_MS: 1000,
  RESUME_AI_MAX_OUTPUT_TOKENS: 1000, AI_RESUME_DAILY_REQUEST_LIMIT: 2, AI_JOB_DAILY_REQUEST_LIMIT: 1,
} }));
vi.mock("./ai-cache.js", () => ({
  analysisCacheKey: (kind: string, provider: string, model: string, content: string) => `${kind}:${provider}:${model}:${content}`,
  readAnalysisCache: async (key: string) => cache.get(key) ?? null,
  writeAnalysisCache: async (key: string, value: unknown) => { cache.set(key, value); },
}));
vi.mock("./ai-usage.js", () => ({ reserveAiRequest: reserve, recordAiTokens: vi.fn().mockResolvedValue(undefined) }));

import { ConfiguredResumeParser } from "./resume-ai-parser.js";

const response = (value: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });

describe("AI analysis grounding and cache", () => {
  beforeEach(() => { cache.clear(); reserve.mockClear(); });

  it("keeps suggestions separate, rejects unsupported qualifications, and caches by content", async () => {
    const request = vi.fn().mockResolvedValue(response({
      headline: "Backend Developer", skills: ["TypeScript", "Kubernetes"],
      experience: [{ name: "Developer", role: "Backend Developer", company: "Acme" }],
      suggestedRoles: ["Platform Engineer"], searchKeywords: ["distributed systems"],
      achievements: ["Built payment service", "Won a Nobel Prize"],
    }));
    const parser = new ConfiguredResumeParser(request as typeof fetch);
    const text = "Backend Developer at Acme. TypeScript. Built payment service.";
    const first = await parser.parseResume(text);
    const second = await parser.parseResume(text);
    expect(first.skills).toEqual(["TypeScript"]);
    expect(first.achievements).toEqual(["Built payment service"]);
    expect(first.suggestedRoles).toEqual(["Platform Engineer"]);
    expect(first.analysisMethod).toBe("openai");
    expect(second).toEqual({ ...first, cacheHit: true });
    expect(request).toHaveBeenCalledTimes(1);
    expect(reserve).toHaveBeenCalledWith("resume", 2);
  });

  it("grounds job skills and experience and uses a separate job budget", async () => {
    const request = vi.fn().mockResolvedValue(response({ requiredSkills: ["TypeScript", "Kubernetes"], minimumYears: 9, explanation: "" }));
    const requirements = await new ConfiguredResumeParser(request as typeof fetch).parseJobRequirements("Backend Developer", "TypeScript and 2+ years experience required.");
    expect(requirements.requiredSkills).toEqual(["TypeScript"]);
    expect(requirements.minimumYears).toBe(2);
    expect(reserve).toHaveBeenCalledWith("job", 1);
  });
});
