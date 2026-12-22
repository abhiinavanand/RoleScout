import type { NormalizedJob, ProviderJob } from "../types/jobs.js";

export function normalizeProviderJob(job: ProviderJob, source: string): NormalizedJob {
  return {
    externalId: clean(job.externalId) || fingerprintJob(job),
    source,
    title: clean(job.title) || "Untitled job",
    companyName: clean(job.companyName) || "Unknown company",
    companyUrl: normalizeUrl(job.companyUrl),
    jobUrl: normalizeUrl(job.jobUrl) ?? "",
    location: cleanNullable(job.location),
    employmentType: normalizeEmploymentType(job.employmentType),
    workplaceType: normalizeWorkplaceType(job.workplaceType),
    description: clean(job.description),
    salaryMin: finiteNumber(job.salaryMin),
    salaryMax: finiteNumber(job.salaryMax),
    salaryCurrency: cleanNullable(job.salaryCurrency),
    salaryPeriod: cleanNullable(job.salaryPeriod),
    postedAt: parseDate(job.postedAt),
    expiresAt: parseDate(job.expiresAt),
    sourceUrl: normalizeUrl(job.sourceUrl),
    rawData: job.rawData ?? null,
  };
}

function normalizeEmploymentType(value: string | undefined): string | null {
  const normalized = clean(value).toLowerCase().replace(/[\s-]+/g, "_");
  const values: Record<string, string> = { full_time: "FULL_TIME", fulltime: "FULL_TIME", part_time: "PART_TIME", parttime: "PART_TIME", contract: "CONTRACTOR", contractor: "CONTRACTOR", internship: "INTERN", intern: "INTERN" };
  return values[normalized] ?? null;
}

function normalizeWorkplaceType(value: string | undefined): string | null {
  const normalized = clean(value).toLowerCase();
  if (normalized === "remote") return "REMOTE";
  if (normalized === "hybrid") return "HYBRID";
  if (normalized === "on-site" || normalized === "onsite" || normalized === "on site") return "ONSITE";
  return null;
}

export function deduplicateJobs(jobs: NormalizedJob[]): NormalizedJob[] {
  const seen = new Set<string>();
  return jobs.filter((job) => {
    const identity = `${job.source}:${job.externalId}`;
    const fallback = `${job.source}:${fingerprintJob(job)}`;
    if (seen.has(identity) || seen.has(fallback)) return false;
    seen.add(identity);
    seen.add(fallback);
    return true;
  });
}

export function canonicalJobUrl(value: string): string {
  const url = new URL(value);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|ref$|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  url.searchParams.sort();
  return url.toString();
}

export function deduplicateAcrossProviders(jobs: NormalizedJob[]): NormalizedJob[] {
  const seen = new Map<string, NormalizedJob>();
  const unique: NormalizedJob[] = [];
  for (const job of jobs) {
    const identity = jobIdentity(job);
    const existing = seen.get(identity);
    const origin = { source: job.source, externalId: job.externalId, jobUrl: job.jobUrl };
    if (existing) {
      existing.provenance?.push(origin);
    } else {
      const original = { ...job, provenance: [origin] };
      seen.set(identity, original);
      unique.push(original);
    }
  }
  return unique;
}

export function jobIdentity(job: Pick<NormalizedJob, "jobUrl" | "companyName" | "title" | "location">): string {
  return [canonicalJobUrl(job.jobUrl), job.companyName, job.title, job.location ?? ""]
    .map((value) => value.toLowerCase().replace(/\s+/g, " ").trim()).join("|");
}

export function fingerprintJob(job: Pick<NormalizedJob, "companyName" | "title" | "location" | "jobUrl"> | ProviderJob): string {
  return [job.companyName, job.title, job.location ?? "", job.jobUrl]
    .map((value) => value.trim().toLowerCase().replace(/\s+/g, " "))
    .join("|");
}

function clean(value: string | undefined): string {
  return value?.replace(/\s+/g, " ").trim() ?? "";
}

function cleanNullable(value: string | undefined): string | null {
  const cleaned = clean(value);
  return cleaned || null;
}

function normalizeUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function finiteNumber(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseDate(value: string | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
