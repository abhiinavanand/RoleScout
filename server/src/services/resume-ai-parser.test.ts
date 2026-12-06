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
  it("stops immediately when Gemini reports a quota error", async () => {
    configured.RESUME_AI_PROVIDER = "gemini";
    const request = vi.fn(async () => Response.json({ error: { status: "RESOURCE_EXHAUSTED" } }, { status: 429 }));
    await expect(new ConfiguredResumeParser(request as typeof fetch).parseResume("Synthetic", { force: true })).rejects.toThrow("429");
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("retains evidenced projects and internships while rejecting unsupported entries", async () => {
    const source = "Experience\nAcme Backend Intern\nBuilt REST APIs\nProjects\nJob Tracker\nBuilt a dashboard";
    const content = JSON.stringify({ experience: [{ name: "Backend Intern", role: "Backend Intern", company: "Acme", kind: "internship", evidence: "Acme Backend Intern", responsibilities: ["Built REST APIs"] }], projects: [{ name: "Job Tracker", evidence: "Job Tracker", responsibilities: ["Built a dashboard"] }, { name: "Invented Project", evidence: "Never appeared" }] });
    const request = vi.fn(async () => Response.json({ choices: [{ message: { content } }] }));
    const result = await new ConfiguredResumeParser(request as typeof fetch).parseResume(source, { force: true });
    expect(result.experience).toHaveLength(1);
    expect(result.projects.map((project) => project.name)).toEqual(["Job Tracker"]);
    expect(result.experience[0].responsibilities).toEqual(["Built REST APIs"]);
    expect(result.cacheHit).toBe(false);
  });
  it("accepts empty optional fields from Gemini without inventing facts", async () => {
    configured.RESUME_AI_PROVIDER = "gemini";
    const content = JSON.stringify({ email: "", phone: "", summary: "", experience: [], projects: [], education: null, skills: [] });
    const request = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: content }] } }] }));
    const result = await new ConfiguredResumeParser(request as typeof fetch).parseResume("Synthetic resume", { force: true });
    expect(result.email).toBeNull();
    expect(result.education).toEqual([]);
  });
  it("uses an explicit education degree as the required display name", async () => {
    const content = JSON.stringify({ education: [{ degree: "Bachelor of Science", institution: "Example University" }] });
    const request = vi.fn(async () => Response.json({ choices: [{ message: { content } }] }));
    const result = await new ConfiguredResumeParser(request as typeof fetch).parseResume("Bachelor of Science\nExample University", { force: true });
    expect(result.education[0].name).toBe("Bachelor of Science");
  });
  it("accepts evidenced certification names and omits link labels without URLs", async () => {
    const content = JSON.stringify({ certifications: ["Cloud Certificate"], links: ["GitHub", "https://example.test/profile"] });
    const request = vi.fn(async () => Response.json({ choices: [{ message: { content } }] }));
    const result = await new ConfiguredResumeParser(request as typeof fetch).parseResume("Cloud Certificate\nhttps://example.test/profile", { force: true });
    expect(result.certifications.map((item) => item.name)).toEqual(["Cloud Certificate"]);
    expect(result.links).toEqual([{ label: "Link", url: "https://example.test/profile" }]);
  });
  it("limits application planning to supplied verified fact IDs", async () => {
    configured.RESUME_AI_PROVIDER = "gemini";
    const response = (selectedFactIds: string[]) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ selectedFactIds, interestSentence: "I am interested in the Engineer role at Acme." }) }] } }] });
    const request = vi.fn(async () => response(["project:0"]));
    const parser = new ConfiguredResumeParser(request as typeof fetch);
    await expect(parser.planApplication("Engineer", "Acme", "Build APIs", [{ id: "project:0", text: "I built a verified project." }])).resolves.toMatchObject({ selectedFactIds: ["project:0"] });
    request.mockResolvedValue(response(["invented:0"]));
    await expect(parser.planApplication("Engineer", "Acme", "Build APIs", [{ id: "project:0", text: "I built a verified project." }])).rejects.toThrow("unsupported application fact");
  });
});
