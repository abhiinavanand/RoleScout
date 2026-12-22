import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as jobsApi from "../api/jobs";
import { useAuth } from "../features/auth/auth-context";
import { clearDiscoverSearch, savedDiscoverSearch, searchParamsForHistory } from "../features/jobs/discover-session";

const statusLabels: Record<string, string> = {
  PENDING: "Queued", PROCESSING: "Searching", COMPLETED: "Completed", FAILED: "Failed", CANCELLED: "Cancelled",
};

export function SearchHistoryPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const client = useQueryClient();
  const searches = useQuery({ queryKey: ["searches", user?.id], queryFn: jobsApi.listSearches,
    refetchInterval: (state) => state.state.data?.searches.some((search) => ["PENDING", "PROCESSING"].includes(search.processingStatus)) ? 3000 : false });
  const refresh = () => void client.invalidateQueries({ queryKey: ["searches"] });
  const cancel = useMutation({ mutationFn: jobsApi.cancelSearch, onSuccess: refresh });
  const cancelAll = useMutation({ mutationFn: jobsApi.cancelPendingSearches, onSuccess: refresh });
  const remove = useMutation({ mutationFn: jobsApi.deleteSearch, onSuccess: (_result, id) => {
    if (user && new URLSearchParams(savedDiscoverSearch(user.id) ?? "").get("searchId") === id) clearDiscoverSearch(user.id);
    refresh();
  } });
  const pendingCount = searches.data?.searches.filter((search) => ["PENDING", "PROCESSING"].includes(search.processingStatus)).length ?? 0;

  if (searches.isLoading) return <main className="page-center" role="status">Loading search history…</main>;
  return <main className="dashboard">
    <div className="page-heading"><div><h1>Search history</h1><p className="lead">Reopen results or manage searches you no longer need.</p></div>
      {pendingCount > 0 && <button className="secondary-button" type="button" disabled={cancelAll.isPending} onClick={() => {
        if (window.confirm(`Cancel all ${pendingCount} pending searches? Results already found will remain available.`)) cancelAll.mutate();
      }}>Cancel all pending ({pendingCount})</button>}</div>
    {searches.error && <p className="form-error" role="alert">Could not load search history. <button className="button-link" onClick={() => void searches.refetch()}>Retry</button></p>}
    {(cancel.error || cancelAll.error || remove.error) && <p className="form-error" role="alert">Could not update search history. Please try again.</p>}
    {!searches.data?.searches.length && !searches.error && <div className="empty-panel"><p>Your searches will appear here.</p><Link to="/jobs">Find jobs</Link></div>}
    <section className="history-list" aria-label="Previous searches">{searches.data?.searches.map((search) => {
      const params = searchParamsForHistory(search);
      const reopen = new URLSearchParams(params);
      reopen.set("searchId", search.id);
      const inProgress = ["PENDING", "PROCESSING"].includes(search.processingStatus);
      const duration = Math.max(0, Math.floor((Date.now() - new Date(search.processingStartedAt ?? search.createdAt).getTime()) / 1000));
      return <article className="history-row" key={search.id}>
        <div><strong>{search.query}</strong><p className="muted">{search.location || "Any location"} · {new Date(search.createdAt).toLocaleDateString()} · {search.resultCount} {search.resultCount === 1 ? "job" : "jobs"}</p>
          <span className={`status-badge status-${search.processingStatus.toLowerCase()}`}>{search.processingStatus === "PROCESSING" && search.resultCount > 0 ? "Partial results" : statusLabels[search.processingStatus] ?? search.processingStatus}{inProgress && duration > 0 ? ` · ${duration}s` : ""}</span>
          {inProgress && duration > (search.processingStatus === "PENDING" ? 30 : 120) && <p className="muted">{search.processingStatus === "PENDING" ? "Still queued. The search worker may be unavailable." : "Taking longer than expected."} You can leave this page; results will remain available.</p>}
          {search.unsupportedFilters.length > 0 && <p className="form-error" role="status">Review unsupported saved filters: {search.unsupportedFilters.join(", ")}.</p>}</div>
        <div className="history-actions"><Link to={`/jobs?${reopen.toString()}`}>{inProgress ? "View progress" : "View results"}</Link>
          {inProgress ? <button className="button-link" type="button" disabled={cancel.isPending} onClick={() => { if (window.confirm("Cancel this search? Existing results will remain.")) cancel.mutate(search.id); }}>Cancel</button> :
            <button className="button-link" type="button" onClick={() => {
              if (search.unsupportedFilters.length) params.set("reviewFilters", search.unsupportedFilters.join(", "));
              else params.set("run", "1");
              navigate(`/jobs?${params.toString()}`);
            }}>{search.unsupportedFilters.length ? "Review filters" : "Search again"}</button>}
          <button className="button-link" type="button" disabled={remove.isPending} onClick={() => {
            if (window.confirm("Delete this search from history? Saved jobs and applications will remain.")) remove.mutate(search.id);
          }}>Delete</button></div>
      </article>;
    })}</section>
  </main>;
}
