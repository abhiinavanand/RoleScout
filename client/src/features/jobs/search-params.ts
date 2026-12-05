import type { JobSearchInput } from "../../api/jobs";
import { findCanonicalLocation, type CanonicalLocation } from "./canonical-locations";

export const employmentTypes = [
  { value: "FULL_TIME", label: "Full-time" },
  { value: "PART_TIME", label: "Part-time" },
  { value: "CONTRACTOR", label: "Contract" },
  { value: "INTERN", label: "Internship" },
];

export const experienceLevels = [
  { value: "ENTRY_LEVEL", label: "Entry level" },
  { value: "MID_LEVEL", label: "Mid-level" },
  { value: "SENIOR_LEVEL", label: "Senior level" },
];

export type SearchFormValues = {
  query: string;
  location: CanonicalLocation | undefined;
  remote: boolean;
  employmentType?: string;
  experienceLevel?: string;
};

function readOption(value: string | null, options: typeof employmentTypes) {
  const normalized = value?.toLowerCase().replace(/[^a-z]/g, "");
  return options.find((option) => [option.value, option.label].some(
    (entry) => entry.toLowerCase().replace(/[^a-z]/g, "") === normalized,
  ))?.value;
}

export function readSearchParams(params: URLSearchParams): SearchFormValues {
  return {
    query: params.get("query")?.slice(0, 200) ?? "",
    location: findCanonicalLocation(params.get("location")) ?? (params.get("remoteOnly") === "true" && params.get("location") === "India" ? findCanonicalLocation("Remote") : undefined),
    remote: params.get("remoteOnly") === "true",
    employmentType: readOption(params.get("employmentType"), employmentTypes),
    experienceLevel: readOption(params.get("experienceLevel"), experienceLevels),
  };
}

export function createSearchParams(input: JobSearchInput) {
  const params = new URLSearchParams({ query: input.query });
  if (input.location) params.set("location", input.location);
  if (input.remote) params.set("remoteOnly", "true");
  if (input.employmentType) params.set("employmentType", input.employmentType);
  if (input.experienceLevel) params.set("experienceLevel", input.experienceLevel);
  return params;
}
