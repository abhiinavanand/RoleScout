import { normalizeSkill, normalizeSkills } from "../../services/skill-normalizer.js";

const knownSkillTerms: Array<[string, string]> = [
  ["javascript", "JavaScript"], ["typescript", "TypeScript"], ["node.js", "Node.js"], ["nodejs", "Node.js"], ["node js", "Node.js"], ["react", "React"], ["postgresql", "PostgreSQL"], ["postgres", "PostgreSQL"], ["sql", "SQL"], ["docker", "Docker"], ["redis", "Redis"],
  ["aws", "AWS"], ["kubernetes", "Kubernetes"], ["python", "Python"], ["java", "Java"], ["express", "Express"], ["graphql", "GraphQL"], ["rest", "REST"], ["rest api", "REST"], ["rest apis", "REST"], ["restful api", "REST"],
  ["golang", "Go"], ["php", "PHP"], ["spring boot", "Spring Boot"], ["fastapi", "FastAPI"], ["mongodb", "MongoDB"], ["mysql", "MySQL"], ["django", "Django"], ["kafka", "Kafka"],
  ["jenkins", "Jenkins"], ["terraform", "Terraform"], ["github actions", "GitHub Actions"], ["helm", "Helm"], ["prometheus", "Prometheus"], ["grafana", "Grafana"],
  ["k8s", "Kubernetes"], ["ci/cd", "CI/CD"], ["docker compose", "Docker Compose"], ["nginx", "Nginx"], ["linux", "Linux"], ["ansible", "Ansible"], ["gcp", "GCP"], ["azure", "Azure"], ["loki", "Loki"], ["git", "Git"],
];

const stopWords = new Set(["a", "an", "and", "developer", "engineer", "for", "full", "in", "of", "the", "to"]);

export function extractJobSkills(job: { rawData: unknown; title: string; description: string }): string[] {
  const rawSkills = readStringArray(job.rawData, ["requiredSkills", "skills", "technologies"]);
  if (rawSkills.length > 0) return normalizeSkills(rawSkills);

  const text = `${job.title} ${job.description}`.toLowerCase();
  return normalizeSkills(knownSkillTerms.filter(([term]) => new RegExp(`\\b${escapeRegExp(term)}\\b`, "i").test(text)).map(([, label]) => label));
}

export function roleTokens(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/node\.js/g, "node")
      .replace(/[^a-z0-9+#.]+/g, " ")
      .split(/\s+/)
      .filter((token) => token.length > 1 && !stopWords.has(token)),
  );
}

export function parseExperienceRange(text: string): { minimum: number; maximum: number | null } | null {
  const yearPattern = /(\d+)\s*(?:(?:-|–|—|to)\s*(\d+)\s*)?\+?\s*(?:years?|yrs?|yoe)\b/gi;
  for (const match of text.matchAll(yearPattern)) {
    const before = text.slice(Math.max(0, match.index - 35), match.index).split(/[.!?\n]/).at(-1) ?? "";
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 35).split(/[.!?\n]/)[0] ?? "";
    if (!/\byoe\b/i.test(match[0]) && !/\b(experience|minimum|at least|required|requirement)\b/i.test(before)
      && !/^\s*(?:of\s+)?(?:[\w-]+\s+){0,3}experience\b/i.test(after)) continue;
    return { minimum: Number(match[1]), maximum: match[2] ? Number(match[2]) : null };
  }
  if (/\b(entry[- ]level|fresher|internship|intern)\b/i.test(text)) return { minimum: 0, maximum: 1 };
  return null;
}

export function extractJobSeniority(title: string, description: string): "entry" | "mid" | "senior" | null {
  if (/\b(senior|staff|principal|lead)\b/i.test(title)) return "senior";
  if (/\b(junior|entry[- ]level|graduate|intern)\b/i.test(title)) return "entry";
  if (/\bmid[- ]level\b/i.test(title)) return "mid";
  const explicitLevel = description.match(/\b(senior|mid|entry)[- ]level\s+(?:role|position|engineer|developer)\b/i);
  return explicitLevel ? explicitLevel[1].toLowerCase() as "entry" | "mid" | "senior" : null;
}

function readStringArray(value: unknown, keys: string[]): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  for (const key of keys) {
    const candidate = (value as Record<string, unknown>)[key];
    if (Array.isArray(candidate) && candidate.every((item) => typeof item === "string")) return candidate;
  }
  return [];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function canonicalizeSkillList(skills: string[]): string[] {
  return normalizeSkills(skills.map(normalizeSkill));
}
