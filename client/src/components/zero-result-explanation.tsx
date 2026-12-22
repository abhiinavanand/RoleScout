import { Link } from "react-router-dom";
import type { ProviderExecution } from "../api/jobs";

type AlternativePatch = {
  query?: string;
  location?: string;
  locationKind?: "worldwide" | "custom";
  remote?: boolean;
  clearFilters?: boolean;
};

function broadenedTitle(query: string): string | null {
  const withoutCombined = query.includes("&") ? query.split("&")[0].trim() : query;
  const simplified = withoutCombined.replace(/^(?:Junior|Entry[- ]Level)\s+/i, "").replace(/\s+Intern(?:ship)?$/i, "").trim();
  return simplified && simplified.toLowerCase() !== query.toLowerCase() ? simplified : null;
}

export function ZeroResultExplanation({
  query,
  location,
  remote,
  employmentType,
  experienceLevel,
  executions,
  onSearchAlternative,
}: {
  query: string;
  location?: string;
  remote?: boolean;
  employmentType?: string;
  experienceLevel?: string;
  executions: ProviderExecution[];
  onSearchAlternative: (patch: AlternativePatch) => void;
}) {
  const fetched = executions.reduce((sum, item) => sum + item.resultCount, 0);
  const cityMismatch = executions.reduce((sum, item) => sum + (item.rejectionCounts?.cityMismatch ?? 0), 0);
  const countryMismatch = executions.reduce((sum, item) => sum + (item.rejectionCounts?.countryMismatch ?? 0), 0);
  const remoteMismatch = executions.reduce((sum, item) => sum + (item.rejectionCounts?.remoteMismatch ?? 0), 0);
  const employmentMismatch = executions.reduce((sum, item) => sum + (item.rejectionCounts?.employmentMismatch ?? 0), 0);

  let reason = `No open listings were returned for "${query}"${location ? ` in ${location}` : ""}.`;
  if (fetched > 0 && (cityMismatch > 0 || countryMismatch > 0)) {
    reason = `Job sources returned ${fetched} listings, but none matched your exact location${location ? ` (${location})` : ""}.`;
  } else if (fetched > 0 && remoteMismatch > 0) {
    reason = `Job sources returned ${fetched} listings, but none were explicitly listed as remote.`;
  } else if (fetched > 0 && employmentMismatch > 0) {
    reason = `Job sources returned ${fetched} listings, but none matched the selected employment type.`;
  }

  const broaderQuery = broadenedTitle(query);

  return (
    <div className="empty-panel">
      <h2>No matching jobs found</h2>
      <p>{reason}</p>
      <div className="empty-actions">
        {broaderQuery && (
          <button className="secondary-button" type="button" onClick={() => onSearchAlternative({ query: broaderQuery })}>
            Search "{broaderQuery}"
          </button>
        )}
        {remote && (
          <button className="secondary-button" type="button" onClick={() => onSearchAlternative({ remote: false })}>
            Include on-site & hybrid
          </button>
        )}
        {(!remote || Boolean(location)) && (
          <button className="secondary-button" type="button" onClick={() => onSearchAlternative({ location: "", locationKind: "worldwide", remote: true })}>
            Search Remote worldwide
          </button>
        )}
        {(employmentType || experienceLevel) && (
          <button className="secondary-button" type="button" onClick={() => onSearchAlternative({ clearFilters: true })}>
            Clear job type & level
          </button>
        )}
      </div>
    </div>
  );
}

export type RecentSearchSummary = {
  id: string;
  sourceResumeId?: string | null;
  query: string;
  location: string | null;
  processingStatus: string;
  resultCount?: number;
  createdAt: string;
};

export function ProfileZeroResultNotice({ searches }: { searches: RecentSearchSummary[] }) {
  const profileSearches = searches.filter(
    (search) => (search.id.startsWith("profile-") || search.id.startsWith("auto-") || Boolean(search.sourceResumeId))
      && search.processingStatus === "COMPLETED",
  );
  if (!profileSearches.length) return null;

  const latestByKey = new Map<string, RecentSearchSummary>();
  for (const search of profileSearches) {
    const key = `${search.query.toLowerCase()}\0${(search.location ?? "").toLowerCase()}`;
    if (!latestByKey.has(key)) latestByKey.set(key, search);
  }
  const zeroSearches = [...latestByKey.values()].filter((search) => search.resultCount === 0);
  if (!zeroSearches.length) return null;

  const locations = [...new Set(zeroSearches.map((search) => search.location || "Worldwide"))];
  const queries = [...new Set(zeroSearches.map((search) => search.query))];
  const baseQueries = new Set(
    queries
      .filter((query) => !/^(?:Junior|Entry[- ]Level)\s+/i.test(query) && !/\bIntern(?:ship)?$/i.test(query) && !query.includes("&"))
      .map((query) => query.trim()),
  );
  const coreRoles = (baseQueries.size > 0
    ? [...baseQueries]
    : [...new Set(queries.map((query) => query.replace(/^(?:Junior|Entry[- ]Level)\s+/i, "").replace(/\s+Intern(?:ship)?$/i, "").split("&")[0].trim()).filter(Boolean))]
  ).slice(0, 2);

  return (
    <section className="panel zero-result-notice" aria-label="Zero-result search notice">
      <p>
        Recent profile searches found 0 listings for <strong>{queries.join(", ")}</strong> in{" "}
        <strong>{locations.join(", ")}</strong>. Location constraints were kept strict.
      </p>
      <div className="empty-actions">
        <Link className="secondary-button" to="/profile">
          Update locations or remote preferences
        </Link>
        {coreRoles.map((role) => (
          <Link
            key={role}
            className="secondary-button"
            to={`/jobs?${new URLSearchParams({ query: role, remoteOnly: "true", locationKind: "worldwide", run: "1" }).toString()}`}
          >
            Search {role} (Remote)
          </Link>
        ))}
      </div>
    </section>
  );
}
