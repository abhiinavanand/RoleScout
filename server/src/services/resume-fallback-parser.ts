import type { CandidateProfileData } from "../types/profile.js";
import { candidateProfileSchema } from "../types/profile.js";
import { normalizeSkills } from "./skill-normalizer.js";

const knownSkills: Record<string, string[]> = {
  JavaScript: ["javascript", "js"],
  TypeScript: ["typescript", "ts"],
  React: ["react", "react.js", "reactjs"],
  "Node.js": ["node", "node.js", "nodejs"],
  PostgreSQL: ["postgres", "postgresql", "postgre sql"],
  Redis: ["redis"],
  Python: ["python"],
  Java: ["java"],
  Go: ["go"],
  AWS: ["aws"],
  Docker: ["docker"],
  Kubernetes: ["kubernetes"],
  Express: ["express"],
  "Next.js": ["next.js", "nextjs"],
  MongoDB: ["mongodb", "mongo"],
  GraphQL: ["graphql"],
  REST: ["rest"],
  Git: ["git"],
};

export function parseResumeDeterministically(text: string): CandidateProfileData {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const email = text.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i)?.[0]?.toLowerCase() ?? null;
  const phone = text.match(/(?:\+?\d[\d\s().-]{7,}\d)/)?.[0]?.trim() ?? null;
  const urls = [...text.matchAll(/https?:\/\/[^\s<>)]+/gi)].map((match) => match[0].replace(/[.,]+$/, ""));
  const skills = normalizeSkills(Object.entries(knownSkills)
    .filter(([, aliases]) => aliases.some((alias) => matchesAlias(text, alias)))
    .map(([skill]) => skill));
  const headline = lines.find((line) => /developer|engineer|designer|manager|analyst|scientist/i.test(line)) ?? null;
  const summaryStart = lines.findIndex((line) => /^summary|^profile|^about me$/i.test(line));
  const summary = summaryStart >= 0 && lines[summaryStart + 1] ? lines[summaryStart + 1] : null;
  const links = urls.map((url) => ({ label: /github/i.test(url) ? "GitHub" : /linkedin/i.test(url) ? "LinkedIn" : "Portfolio", url }));
  return candidateProfileSchema.parse({
    headline,
    summary,
    email,
    phone,
    skills,
    links,
    experience: parseExperienceSection(text),
    projects: parseProjectSection(text),
  });
}

function sectionLines(text: string, heading: string): string[] {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const start = lines.findIndex((line) => line.toLowerCase() === heading);
  if (start < 0) return [];
  const end = lines.findIndex((line, index) => index > start && /^(education|experience|work experience|professional experience|projects|personal projects|skills|technical skills|certifications|achievements|publications|contact)$/i.test(line));
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

function isBullet(line: string): boolean {
  return /^[•●▪–—*-]\s+/.test(line);
}

function splitEntries(lines: string[]): Array<{ heading: string; detail: string[] }> {
  const entries: Array<{ heading: string; detail: string[] }> = [];
  for (const line of lines) {
    if (!isBullet(line) && (entries.length === 0 || line.includes("|") || /\b(?:19|20)\d{2}\s*[–—-]/.test(line))) {
      entries.push({ heading: line, detail: [] });
    } else if (entries.length) {
      entries.at(-1)!.detail.push(line);
    }
  }
  return entries;
}

function bullets(lines: string[]): string[] {
  const result: string[] = [];
  for (const line of lines) {
    if (isBullet(line)) result.push(line.replace(/^[•●▪–—*-]\s+/, ""));
    else if (result.length) result[result.length - 1] += ` ${line}`;
  }
  return result;
}

function parseExperienceSection(text: string): CandidateProfileData["experience"] {
  const lines = sectionLines(text, "experience").length ? sectionLines(text, "experience") : sectionLines(text, "professional experience");
  const entries = splitEntries(lines);
  return entries.map(({ heading, detail }) => {
    const date = heading.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d{4})[^–—]*[–—-]\s*(?:Present|Current|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[^\n]*|\d{4})/i)?.[0] ?? "";
    const company = date ? heading.replace(date, "").trim() : heading.trim();
    const role = detail.find((line) => !isBullet(line)) ?? "";
    const responsibilities = bullets(detail.slice(role ? 1 : 0));
    return {
      name: role || company,
      role,
      company,
      location: "",
      startDate: date.split(/[–—]/)[0]?.trim() ?? "",
      endDate: date.split(/[–—]/)[1]?.trim() ?? "",
      kind: /\bintern(ship)?\b/i.test(role) ? "internship" as const : "professional" as const,
      responsibilities,
      achievements: [],
      description: responsibilities.join(" "),
      evidence: [heading, ...detail].join("\n").slice(0, 2000),
      technologies: normalizeSkills(Object.entries(knownSkills).filter(([, aliases]) => aliases.some((alias) => matchesAlias(detail.join(" "), alias))).map(([skill]) => skill)),
    };
  }).filter((item) => item.role || item.company);
}

function parseProjectSection(text: string): CandidateProfileData["projects"] {
  const lines = sectionLines(text, "projects").length ? sectionLines(text, "projects") : sectionLines(text, "personal projects");
  return splitEntries(lines).map(({ heading, detail }) => {
    const [name, technologies] = heading.split(/\s*\|\s*/, 2);
    const responsibilities = bullets(detail);
    return {
      name: name.trim(),
      technologies: technologies ? technologies.split(",").map((item) => item.trim()).filter(Boolean) : [],
      responsibilities,
      achievements: [],
      startDate: "",
      endDate: "",
      description: responsibilities.join(" "),
      evidence: [heading, ...detail].join("\n").slice(0, 2000),
    };
  }).filter((item) => item.name);
}

function matchesAlias(text: string, alias: string): boolean {
  const escapedAlias = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const boundary = alias.length <= 2 ? "(?<![A-Za-z.])" : "\\b";
  return new RegExp(`${boundary}${escapedAlias}\\b`, "i").test(text);
}
