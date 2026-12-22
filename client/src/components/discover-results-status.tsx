import { LoadingSpinner } from "./loading-spinner";

export function DiscoverResultsStatus({ searching, showResults, count, partialFailure, queued, delayed }: {
  searching: boolean;
  showResults: boolean;
  count?: number;
  partialFailure: boolean;
  queued?: boolean;
  delayed?: boolean;
}) {
  return <>
    {searching && <p className="discover-progress" role="status"><LoadingSpinner label="Finding jobs" />{queued && delayed ? "Still queued. Search processing may be unavailable; you can leave this page or cancel." : queued ? "Search queued…" : delayed ? "Search is taking longer than usual. Results found so far will stay available." : "Finding more opportunities..."}</p>}
    {partialFailure && <p className="discover-warning" role="status">Some job sources couldn't finish. These results may be incomplete.</p>}
    {showResults && <h2 className="discover-count">{count === undefined ? "Loading jobs..." : `${count} ${count === 1 ? "job" : "jobs"} found`}</h2>}
  </>;
}
