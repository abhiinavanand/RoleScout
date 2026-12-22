import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import * as analyticsApi from "../api/analytics";
import * as applicationsApi from "../api/applications";
import * as jobsApi from "../api/jobs";
import * as resumeApi from "../api/resumes";
import { useAuth } from "../features/auth/auth-context";

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const resumes = useQuery({ queryKey: ["resumes"], queryFn: resumeApi.listResumes });
  const analytics = useQuery({ queryKey: ["analytics", "overview", "30d"], queryFn: () => analyticsApi.getOverview("30d") });
  const applications = useQuery({ queryKey: ["applications"], queryFn: () => applicationsApi.listApplications() });
  const resumeReady = resumes.data?.resumes.some((resume) => resume.processingStatus === "COMPLETED") ?? false;
  const resumePending = resumes.data?.resumes.some((resume) => ["PENDING", "PROCESSING"].includes(resume.processingStatus)) ?? false;
  const searchPlan = useQuery({ queryKey: ["profile-search-plan"], queryFn: resumeApi.getProfileSearchPlan, enabled: resumeReady });
  const recommendations = useQuery({ queryKey: ["recommendations", 1], queryFn: () => jobsApi.listRecommendations(1, 3), enabled: resumeReady });
  const discover = useMutation({
    mutationFn: resumeApi.discoverFromProfile,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["recommendation-searches"] });
      void client.invalidateQueries({ queryKey: ["recommendations"] });
      navigate("/recommendations");
    },
  });
  const summary = analytics.data?.summary;

  return <main className="dashboard overview-page">
    <header className="page-heading"><div><h1>Overview</h1><p className="lead">Welcome back, {user?.name}.</p></div></header>
    <section className="overview-status" aria-label="Resume status">
      <div><span className="muted">Resume</span><strong>{resumes.isLoading ? "Checking…" : resumeReady ? "Ready" : resumePending ? "Processing" : "Not uploaded"}</strong></div>
      {!resumes.isLoading && (resumeReady && searchPlan.data?.plan && searchPlan.data.providerAvailable
        ? <button className="primary-button" type="button" disabled={discover.isPending} onClick={() => discover.mutate()}>{discover.isPending ? "Starting…" : "Search from profile"}</button>
        : <Link className="primary-button" to={resumeReady ? searchPlan.data?.providerAvailable ? "/profile" : "/jobs" : "/resume"}>{resumeReady ? searchPlan.data?.providerAvailable ? "Review profile" : "Explore jobs" : resumePending ? "View resume" : "Upload resume"}</Link>)}
    </section>
    {searchPlan.data && searchPlan.data.plans.length > 0 && <details className="profile-advanced"><summary>Review {searchPlan.data.plans.length} planned searches</summary><ul>{searchPlan.data.plans.map((plan) => <li key={`${plan.query}:${plan.location}`}>{plan.query} · {plan.location || "Worldwide"}{plan.remote ? " · Remote" : ""}</li>)}</ul><Link to="/profile">Edit target roles and locations</Link></details>}
    {resumes.error && <p className="form-error" role="alert">Could not load resume status. <button className="button-link" onClick={() => void resumes.refetch()}>Retry</button></p>}
    {discover.error && <p className="form-error" role="alert">{discover.error.message}</p>}
    {resumeReady && searchPlan.data && !searchPlan.data.plan && <p className="muted">Add a target role or headline in your profile to search from it.</p>}
    <section className="overview-metrics" aria-label="Last 30 days of activity">
      {[["Saved jobs", summary?.savedJobs], ["Applications", summary?.applications], ["Searches", summary?.searches]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{analytics.isLoading ? "…" : value ?? "—"}</strong></div>)}
    </section>
    {analytics.error && <p className="form-error" role="alert">Could not load activity. <button className="button-link" onClick={() => void analytics.refetch()}>Retry</button></p>}
    <section className="overview-section" aria-label="Recommended jobs"><div className="section-heading"><h2>Recommended jobs</h2><Link to="/recommendations">View all</Link></div>
      {recommendations.isLoading && <p className="muted">Loading matches…</p>}
      {resumeReady && recommendations.error && <p className="form-error" role="alert">Matches unavailable. <button className="button-link" onClick={() => void recommendations.refetch()}>Retry</button></p>}
      {!resumeReady && !resumes.isLoading && <p className="muted">Upload a resume to see personalized recommendations.</p>}
      {recommendations.data?.recommendations.length === 0 && <p className="muted">No matches yet. <Link to="/jobs">Explore jobs</Link>.</p>}
      {recommendations.data?.recommendations.slice(0, 3).map(({ job, match }) => <Link className="overview-row" key={job.id} to={`/jobs/${job.id}`}><span><strong>{job.title}</strong><small>{job.companyName} · {job.location ?? "Location not listed"}</small></span><b title="Overall suitability">{match.score}%</b></Link>)}
    </section>
    {Boolean(applications.data?.items.length) && <section className="overview-section" aria-label="Recent applications"><div className="section-heading"><h2>Recent activity</h2><Link to="/applications">View all</Link></div>{applications.data?.items.slice(0, 3).map((item) => <Link className="overview-row" key={item.id} to={`/jobs/${item.job.id}`}><span><strong>{item.job.title}</strong><small>{item.job.companyName}</small></span><span className="muted">{item.status.toLowerCase()}</span></Link>)}</section>}
    {applications.error && <p className="form-error" role="alert">Could not load recent applications.</p>}
  </main>;
}
