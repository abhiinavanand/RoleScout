import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as jobsApi from "../api/jobs";
import { createSearchParams, employmentTypes, experienceLevels } from "../features/jobs/search-params";

export function SearchHistoryPage() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const searches = useQuery({ queryKey: ["searches"], queryFn: jobsApi.listSearches });
  const remove = useMutation({
    mutationFn: jobsApi.deleteSearch,
    onSuccess: () => client.invalidateQueries({ queryKey: ["searches"] }),
  });

  const repeat = useMutation({
    mutationFn: ({ input }: { id: string; input: jobsApi.JobSearchInput }) => jobsApi.searchJobs(input),
    onSuccess: () => { void client.invalidateQueries({ queryKey: ["searches"] }); },
  });

  function repeatSearch(id: string, input: jobsApi.JobSearchInput) {
    repeat.mutate({ id, input }, {
      onSuccess: ({ searchId }) => {
        const params = createSearchParams(input);
        params.set("searchId", searchId);
        navigate(`/jobs?${params}`);
      },
    });
  }

  return <main id="main-content" tabIndex={-1} className="dashboard">
    <h1>Search history</h1>
    <p className="lead">Review recent searches and reuse their filters.</p>
    {searches.isPending && <p role="status">Loading search history…</p>}
    {searches.error && <div className="error-state" role="alert">
      <p>Couldn't load search history.</p>
      <button className="secondary-button" onClick={() => void searches.refetch()}>Retry</button>
    </div>}
    {searches.isSuccess && !searches.data.searches.length && <div className="empty-panel">
      <p>Your searches will appear here.</p><Link to="/jobs">Search for jobs</Link>
    </div>}
    <div className="history-list">{searches.data?.searches.map((search) => {
      const { remote, employmentType, experienceLevel } = search.filters;
      const status = search.processingStatus === "COMPLETED" ? "Completed" : search.processingStatus === "FAILED" ? "Search failed" : "Processing";
      const input: jobsApi.JobSearchInput = {
        query: search.query,
        location: search.location ?? undefined,
        remote: remote === true,
        employmentType: typeof employmentType === "string" ? employmentType : undefined,
        experienceLevel: typeof experienceLevel === "string" ? experienceLevel : undefined,
      };
      const summary = [
        search.location,
        employmentTypes.find(({ value }) => value === employmentType)?.label ?? employmentType,
        experienceLevels.find(({ value }) => value === experienceLevel)?.label ?? experienceLevel,
        remote === true ? "Remote only" : undefined,
      ].filter((item): item is string => typeof item === "string" && Boolean(item));
      return <article className="history-row" key={search.id}>
        <div><h2>{search.query}</h2>
          <p className="muted">{summary.join(" · ") || "No additional filters"} · {new Date(search.createdAt).toLocaleDateString()}</p>
          <span className={`status-badge status-${search.processingStatus.toLowerCase()}`}>{status}</span>
          {repeat.isError && repeat.variables.id === search.id && <p className="form-error" role="alert">{repeat.error.message}</p>}
          {remove.isError && remove.variables === search.id && <p className="form-error" role="alert">Couldn't delete this search. Try again.</p>}
        </div>
        <div className="history-actions">
          <button className="secondary-button" type="button" disabled={repeat.isPending || remove.isPending}
            onClick={() => repeatSearch(search.id, input)}>
            {repeat.isPending && repeat.variables.id === search.id ? "Starting search…" : "Search again"}
          </button>
          <button className="button-link" onClick={() => remove.mutate(search.id)} disabled={remove.isPending}>Delete</button>
        </div>
      </article>;
    })}</div>
  </main>;
}
