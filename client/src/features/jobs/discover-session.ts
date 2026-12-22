import type { listSearches } from "../../api/jobs";
import type { SearchFormValues } from "../../components/search-form";

type Search = Awaited<ReturnType<typeof listSearches>>["searches"][number];

export function searchParamsForHistory(search: Search): URLSearchParams {
  const filters = search.filters as { employmentType?: string; experienceLevel?: string; remote?: boolean; providers?: string[]; locationKind?: string; locationCountryCode?: string; targetResults?: number };
  return new URLSearchParams({
    query: search.query,
    ...(search.location ? { location: search.location } : {}),
    ...(filters.locationKind ? { locationKind: filters.locationKind } : {}),
    ...(filters.locationCountryCode ? { locationCountryCode: filters.locationCountryCode } : {}),
    remoteOnly: String(filters.remote ?? false),
    ...(filters.employmentType ? { employmentType: filters.employmentType } : {}),
    ...(filters.experienceLevel ? { experienceLevel: filters.experienceLevel } : {}),
    ...(filters.providers?.length ? { providers: filters.providers.join(",") } : {}),
    ...(filters.targetResults ? { targetResults: String(filters.targetResults) } : {}),
  });
}

const key = (userId: string) => `rolescout:discover:${userId}`;
const pendingKey = (userId: string) => `rolescout:discover-pending:${userId}`;
const draftKey = (userId: string) => `rolescout:discover-draft:${userId}`;

export function savedDiscoverDraft(userId: string, searchId: string | null): SearchFormValues | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey(userId)) ?? "null") as { searchId: string | null; values: SearchFormValues } | null;
    return draft?.searchId === searchId && typeof draft.values?.query === "string" && typeof draft.values.remote === "boolean" ? draft.values : null;
  } catch { return null; }
}

export function rememberDiscoverDraft(userId: string, searchId: string | null, values: SearchFormValues): void {
  try { sessionStorage.setItem(draftKey(userId), JSON.stringify({ searchId, values })); } catch { /* Session storage is optional. */ }
}

export function clearDiscoverDraft(userId: string): void {
  try { sessionStorage.removeItem(draftKey(userId)); } catch { /* No stored draft. */ }
}

export function savedDiscoverSearch(userId: string): string | null {
  try {
    const value = sessionStorage.getItem(key(userId));
    return value && new URLSearchParams(value).has("searchId") ? value : null;
  } catch {
    return null;
  }
}

export function rememberDiscoverSearch(userId: string, search: string): void {
  try {
    if (new URLSearchParams(search).has("searchId")) sessionStorage.setItem(key(userId), search);
  } catch { /* Session storage can be unavailable in private browsing. */ }
}

export function clearDiscoverSearch(userId: string): void {
  try { sessionStorage.removeItem(key(userId)); sessionStorage.removeItem(pendingKey(userId)); sessionStorage.removeItem(draftKey(userId)); } catch { /* No stored state. */ }
}

export function cancelDiscoverSubmission(userId: string): void {
  try { sessionStorage.removeItem(pendingKey(userId)); } catch { /* No stored state. */ }
}

export function beginDiscoverSubmission(userId: string, criteria = ""): string {
  try {
    const previous = JSON.parse(sessionStorage.getItem(pendingKey(userId)) ?? "null") as { token: string; criteria: string } | null;
    if (criteria && previous?.criteria === criteria) return previous.token;
  } catch { /* No stored state. */ }
  const token = crypto.randomUUID();
  try { sessionStorage.setItem(pendingKey(userId), JSON.stringify({ token, criteria })); } catch { /* No stored state. */ }
  return token;
}

export function rememberSubmittedSearch(userId: string, token: string, criteria: string, searchId: string, notify = true): boolean {
  try {
    const pending = JSON.parse(sessionStorage.getItem(pendingKey(userId)) ?? "null") as { token: string; criteria: string } | null;
    if (pending?.token !== token) return false;
    const params = new URLSearchParams(criteria);
    params.set("searchId", searchId);
    sessionStorage.setItem(key(userId), params.toString());
    sessionStorage.removeItem(pendingKey(userId));
    if (notify) window.dispatchEvent(new CustomEvent("rolescout:discover-restored", { detail: userId }));
    return true;
  } catch { return false; }
}
