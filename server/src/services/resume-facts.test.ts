import { describe, expect, it } from "vitest";
import { candidateProfileSchema } from "../types/profile.js";
import { extractResumeFacts } from "./resume-facts.js";

describe("extractResumeFacts", () => {
  it("groups stated skills and internships without inventing industries or suggestions", () => {
    const profile = candidateProfileSchema.parse({ headline: "Senior Engineer", skills: ["TypeScript", "React", "Docker", "Leadership"], experience: [{ name: "Software Intern", role: "Software Intern", company: "Acme" }] });
    const facts = extractResumeFacts(profile);
    expect(facts.programmingLanguages).toEqual(["TypeScript"]);
    expect(facts.frameworks).toEqual(["React"]);
    expect(facts.softSkills).toEqual(["Leadership"]);
    expect(facts.internships).toEqual([{ role: "Software Intern", company: "Acme" }]);
    expect(facts.experience).toEqual([]);
    expect(facts.seniority).toBe("senior");
    expect(facts.industries).toEqual([]);
    expect(facts.suggestions).toEqual([]);
  });
});
