import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as jobsApi from "../api/jobs";
import * as applicationsApi from "../api/applications";
import { JobMatchPanel } from "../components/job-match-panel";
import { JobDescription } from "../components/job-description";

export function RecommendationsPage() {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState("score");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const client = useQueryClient();
  const recommendations = useQuery({ queryKey: ["recommendations", page], queryFn: () => jobsApi.listRecommendations(page) });
  const save = useMutation({ mutationFn: applicationsApi.saveJob, onSuccess: () => { void client.invalidateQueries({ queryKey: ["recommendations"] }); void client.invalidateQueries({ queryKey: ["saved-jobs"] }); } });
  const data = recommendations.data;
  const rows = useMemo(() => {
    const term = filter.trim().toLowerCase();
    const matching = (data?.recommendations ?? []).filter(({ job }) => !term || `${job.title} ${job.companyName} ${job.location ?? ""}`.toLowerCase().includes(term));
    return matching.sort((left, right) => sort === "confidence" ? right.match.confidence - left.match.confidence || right.match.score - left.match.score
      : sort === "recent" ? (Date.parse(right.job.postedAt ?? "") || 0) - (Date.parse(left.job.postedAt ?? "") || 0)
      : sort === "score-asc" ? left.match.score - right.match.score : right.match.score - left.match.score);
  }, [data, filter, sort]);
  const selected = rows.find((item) => item.job.id === selectedId) ?? rows[0];

  return <main className="dashboard recommendations-page">
    <h1>AI Matches</h1><p className="lead">Deterministic compatibility scores with evidence-based confidence. Select a job to review the details.</p>
    {recommendations.isLoading && <p className="muted" aria-live="polite">Loading recommendations…</p>}
    {recommendations.error && <div className="error-state" role="alert"><p>{recommendations.error.message}</p><button className="secondary-button" onClick={() => void recommendations.refetch()}>Retry</button></div>}
    {data && data.recommendations.length === 0 && <div className="empty-panel"><h2>No matching jobs yet</h2><p>{data.pagination.evaluatedJobs === 0 ? "Search for jobs to build your recommendation pool." : "Try updating your profile to improve your matches."}</p><Link className="primary-button" to={data.pagination.evaluatedJobs === 0 ? "/jobs" : "/profile"}>{data.pagination.evaluatedJobs === 0 ? "Find jobs" : "Complete profile"}</Link></div>}
    {data && data.recommendations.length > 0 && <>
      <div className="matches-controls"><label>Filter this page<input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Title, company or location" /></label><label>Sort this page<select value={sort} onChange={(event) => setSort(event.target.value)}><option value="score">Highest compatibility</option><option value="confidence">Highest confidence</option><option value="recent">Most recent</option><option value="score-asc">Lowest compatibility</option></select></label></div>
      <div className="matches-layout"><div className="matches-table-wrap"><table className="matches-table"><thead><tr><th>Job</th><th>Company</th><th>Location</th><th>Experience</th><th>Compatibility</th><th>Confidence</th><th>Save</th></tr></thead><tbody>{rows.map((item) => <tr key={item.job.id} className={selected?.job.id === item.job.id ? "is-selected" : ""}>
        <td><button className="match-row-select" type="button" onClick={() => setSelectedId(item.job.id)} aria-pressed={selected?.job.id === item.job.id}>{item.job.title}</button></td>
        <td>{item.job.companyName}</td><td>{item.job.location ?? "Not listed"}</td>
        <td title={item.match.breakdown.experience.reason}>{item.match.breakdown.experience.available ? `${item.match.breakdown.experience.score}%` : "Unknown"}</td>
        <td className="score-cell">{item.match.score}%</td><td>{item.match.confidence}%</td>
        <td><button className="button-link" type="button" disabled={item.state.saved || save.isPending} onClick={() => save.mutate(item.job.id)} aria-label={item.state.saved ? `${item.job.title} saved` : `Save ${item.job.title}`}>{item.state.saved ? "Saved" : "Save"}</button></td>
      </tr>)}</tbody></table>{!rows.length && <p className="muted matches-empty">No jobs on this page match your filter.</p>}{save.error && <p className="form-error" role="alert">Could not save the job. Please try again.</p>}</div>
      {selected && <aside className="matches-detail" aria-label="Selected match details"><h2>{selected.job.title}</h2><p className="muted">{selected.job.companyName} · {selected.job.location ?? "Location not listed"}</p><div className="job-actions"><a className="primary-button" href={selected.job.jobUrl} target="_blank" rel="noreferrer">Apply externally ↗</a><Link className="secondary-button" to={`/jobs/${selected.job.id}`}>Full details</Link></div><JobMatchPanel match={selected.match} /><JobDescription text={selected.job.description} /></aside>}
      </div>
      <div className="pagination"><button className="secondary-button" disabled={page === 1} onClick={() => { setPage((current) => current - 1); setSelectedId(null); }}>Previous</button><span>Page {page} of {data.pagination.totalPages}</span><button className="secondary-button" disabled={page >= data.pagination.totalPages} onClick={() => { setPage((current) => current + 1); setSelectedId(null); }}>Next</button></div>
    </>}
  </main>;
}
