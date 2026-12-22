import { useEffect, useMemo, useRef } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import * as jobsApi from "../api/jobs";
import * as applicationsApi from "../api/applications";
import { JobCard } from "../components/job-card";
import { JobDescription } from "../components/job-description";
import { SearchForm, type SearchFormValues } from "../components/search-form";
import { LoadingSpinner } from "../components/loading-spinner";
import { findCanonicalLocation } from "../features/jobs/canonical-locations";
import { SearchSubmissionGuard } from "../features/jobs/search-submission-guard";
import { providerLabel } from "../features/jobs/provider-label";
import { DiscoverResultsStatus } from "../components/discover-results-status";
import { ZeroResultExplanation } from "../components/zero-result-explanation";
import { useAuth } from "../features/auth/auth-context";
import { beginDiscoverSubmission, cancelDiscoverSubmission, clearDiscoverDraft, clearDiscoverSearch, rememberDiscoverDraft, rememberDiscoverSearch, rememberSubmittedSearch, savedDiscoverDraft, savedDiscoverSearch } from "../features/jobs/discover-session";

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("Choose a location")) return message;
  if (message.includes("rate") || message.includes("frequently")) return "You're searching too frequently. Please wait a moment before trying again.";
  if (message.includes("provider") || message.includes("unavailable")) return "Job search is temporarily unavailable. Please try again in a few minutes.";
  if (message.includes("Authentication") || message.includes("session")) return "Your session has expired. Please sign in again.";
  return "Couldn't reach RoleScout. Check your connection and try again.";
}

export function JobsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const routeLocation = useLocation();
  const query = searchParams.get("query") ?? "";
  const location = findCanonicalLocation(searchParams.get("location"), searchParams.get("locationKind"));
  const page = Math.min(25, Math.max(1, Math.floor(Number(searchParams.get("page") ?? "1") || 1)));
  const searchId = searchParams.get("searchId");
  const filtersToReview = searchParams.get("reviewFilters");
  const selectedJobId = searchParams.get("jobId");
  const source = searchParams.get("source") ?? undefined;
  const guard = useRef<SearchSubmissionGuard | null>(null);
  const jobListRef = useRef<HTMLElement>(null);
  const jobPreviewRef = useRef<HTMLElement>(null);
  if (!guard.current) guard.current = new SearchSubmissionGuard();
  const handledHistoryRun = useRef<string | null>(null);
  useEffect(() => {
    if (!user || searchParams.size || routeLocation.pathname !== "/jobs") return;
    const saved = savedDiscoverSearch(user.id);
    if (saved) setSearchParams(saved, { replace: true });
  }, [user?.id, routeLocation.pathname, searchParams.size, setSearchParams]);
  useEffect(() => {
    if (user && searchId) {
      cancelDiscoverSubmission(user.id);
      rememberDiscoverSearch(user.id, searchParams.toString());
    }
  }, [user?.id, searchId, searchParams]);
  useEffect(() => {
    if (!user) return;
    const restore = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== user.id || window.location.pathname !== "/jobs") return;
      if (!new URLSearchParams(window.location.search).has("searchId")) {
        const saved = savedDiscoverSearch(user.id);
        if (saved) setSearchParams(saved, { replace: true });
      }
    };
    window.addEventListener("rolescout:discover-restored", restore);
    return () => window.removeEventListener("rolescout:discover-restored", restore);
  }, [user?.id, setSearchParams]);
  const client = useQueryClient();
  const search = useMutation({ mutationFn: ({ input, signal, idempotencyKey }: { input: jobsApi.JobSearchInput; signal: AbortSignal; idempotencyKey?: string }) => jobsApi.searchJobs(input, signal, idempotencyKey) });
  useEffect(() => {
    if (guard.current?.navigate(routeLocation.pathname, routeLocation.search)) {
      if (user) cancelDiscoverSubmission(user.id);
      search.reset();
    }
  }, [routeLocation.key, routeLocation.pathname, routeLocation.search, user?.id]);
  const searchStatus = useQuery({
    queryKey: ["search-status", searchId],
    queryFn: () => jobsApi.getSearchStatus(searchId ?? ""),
    enabled: Boolean(searchId),
    refetchInterval: (queryState) => queryState.state.status === "error" || ["COMPLETED", "FAILED", "CANCELLED"].includes(queryState.state.data?.processingStatus ?? "") ? false : 2000,
  });
  const finishedProviderCount = searchStatus.data?.providerExecutions.filter((execution) => execution.status !== "RUNNING").length ?? 0;
  useEffect(() => {
    if (searchId && searchStatus.data) void client.invalidateQueries({ queryKey: ["search-results", searchId] });
  }, [client, searchId, searchStatus.data?.resultCount, finishedProviderCount, searchStatus.data?.processingStatus]);
  const capabilities = useQuery({ queryKey: ["job-provider-capabilities"], queryFn: jobsApi.getProviderCapabilities });
  const jobs = useQuery({ queryKey: ["search-results", searchId, page, source], queryFn: () => jobsApi.getSearchResults(searchId ?? "", page, 20, source), enabled: Boolean(searchId) && Boolean(searchStatus.data) });
  const earlierPages = useQueries({ queries: Array.from({ length: Math.max(0, page - 1) }, (_, index) => ({
    queryKey: ["search-results", searchId, index + 1, source],
    queryFn: () => jobsApi.getSearchResults(searchId ?? "", index + 1, 20, source),
    enabled: Boolean(searchId) && Boolean(searchStatus.data),
  })) });
  const visibleJobs = [...earlierPages.flatMap((result) => result.data?.jobs ?? []), ...(jobs.data?.jobs ?? [])];
  const scrollKey = user && searchId ? `rolescout:discover-scroll:${user.id}:${searchId}:${page}:${source ?? "all"}` : null;
  useEffect(() => {
    if (!scrollKey || !jobs.isSuccess) return;
    try {
      const positions = JSON.parse(sessionStorage.getItem(scrollKey) ?? "{}") as { page?: number; list?: number; preview?: number };
      requestAnimationFrame(() => {
        if (jobListRef.current) jobListRef.current.scrollTop = positions.list ?? 0;
        if (jobPreviewRef.current) jobPreviewRef.current.scrollTop = positions.preview ?? 0;
        if (positions.page) window.scrollTo(0, positions.page);
      });
    } catch { /* Scroll restoration is optional when storage is unavailable. */ }
    const rememberPageScroll = () => {
      try {
        const positions = JSON.parse(sessionStorage.getItem(scrollKey) ?? "{}") as Record<string, number>;
        sessionStorage.setItem(scrollKey, JSON.stringify({ ...positions, page: window.scrollY }));
      } catch { /* Scroll restoration is optional. */ }
    };
    window.addEventListener("scroll", rememberPageScroll, { passive: true });
    return () => window.removeEventListener("scroll", rememberPageScroll);
  }, [scrollKey, jobs.isSuccess]);
  function rememberPaneScroll(pane: "list" | "preview", position: number) {
    if (!scrollKey) return;
    try {
      const positions = JSON.parse(sessionStorage.getItem(scrollKey) ?? "{}") as Record<string, number>;
      sessionStorage.setItem(scrollKey, JSON.stringify({ ...positions, [pane]: position }));
    } catch { /* Scroll restoration is optional. */ }
  }
  const saved = useQuery({ queryKey: ["saved-jobs"], queryFn: applicationsApi.listSavedJobs });
  const save = useMutation({ mutationFn: applicationsApi.saveJob, onSuccess: () => client.invalidateQueries({ queryKey: ["saved-jobs"] }) });
  const savedJobIds = useMemo(() => new Set(saved.data?.items.map((item) => item.job.id)), [saved.data]);
  const showResults = Boolean(searchId) && Boolean(searchStatus.data && (searchStatus.data.resultCount > 0 || ["COMPLETED", "FAILED", "CANCELLED"].includes(searchStatus.data.processingStatus)));
  const formKey = [searchId, query, searchParams.get("location"), searchParams.get("remoteOnly"), searchParams.get("employmentType"), searchParams.get("experienceLevel"), searchParams.get("providers"), searchParams.get("locationKind"), searchParams.get("targetResults")].join("|");
  const selectedJob = visibleJobs.find((job) => job.id === selectedJobId) ?? visibleJobs[0];
  const selectedMatch = useQuery({ queryKey: ["job-match", selectedJob?.id], queryFn: () => jobsApi.getJobMatch(selectedJob?.id ?? ""), enabled: Boolean(selectedJob?.id) });
  const cancel = useMutation({ mutationFn: jobsApi.cancelSearch, onSuccess: () => { void client.invalidateQueries({ queryKey: ["search-status", searchId] }); void client.invalidateQueries({ queryKey: ["searches"] }); } });

  function submit(values: SearchFormValues) {
    if (user) clearDiscoverDraft(user.id);
    guard.current?.cancel();
    search.reset();
    const criteria = {
      query: values.query,
      location: values.location?.canonicalName ?? "",
      ...(values.location?.kind ? { locationKind: values.location.kind } : {}),
      ...(values.location?.countryCode ? { locationCountryCode: values.location.countryCode } : {}),
      remoteOnly: String(values.remote),
      ...(values.employmentType ? { employmentType: values.employmentType } : {}),
      ...(values.experienceLevel ? { experienceLevel: values.experienceLevel } : {}),
      ...(values.providers?.length ? { providers: values.providers.join(",") } : {}),
      targetResults: String(values.targetResults ?? 100),
      page: "1",
    };
    const criteriaString = new URLSearchParams(criteria).toString();
    const submissionGuard = guard.current;
    if (!submissionGuard) return;
    const submission = submissionGuard.start(criteriaString);
    const submissionToken = user ? beginDiscoverSubmission(user.id, criteriaString) : "";
    setSearchParams(criteria);
    search.mutateAsync({ input: {
      query: values.query,
      location: values.location?.kind === "worldwide" ? undefined : values.location?.canonicalName,
      locationKind: values.location?.kind,
      locationCountryCode: values.location?.countryCode,
      remote: values.remote,
      ...(values.employmentType ? { employmentType: values.employmentType } : {}),
      ...(values.experienceLevel ? { experienceLevel: values.experienceLevel } : {}),
      ...(values.providers?.length ? { providers: values.providers } : {}),
      page: 1,
      limit: 20,
      targetResults: values.targetResults ?? 100,
    }, signal: submission.signal, idempotencyKey: submissionToken || undefined }).then((result) => {
      void client.invalidateQueries({ queryKey: ["searches"] });
      const ownsCurrentPage = guard.current?.complete(submission.id, window.location.pathname, window.location.search) ?? false;
      if (user) rememberSubmittedSearch(user.id, submissionToken, criteriaString, result.searchId, !ownsCurrentPage);
      if (!ownsCurrentPage) return;
      setSearchParams({ ...criteria, searchId: result.searchId });
    }).catch(() => undefined);
  }

  function goToPage(nextPage: number) {
    if (nextPage < 1) return;
    const next = new URLSearchParams(searchParams);
    next.set("page", String(nextPage));
    setSearchParams(next);
  }

  const initialValues: SearchFormValues = {
    query,
    location,
    remote: searchParams.get("remoteOnly") === "true",
    employmentType: searchParams.get("employmentType") || undefined,
    experienceLevel: searchParams.get("experienceLevel") || undefined,
    providers: searchParams.get("providers")?.split(",").filter(Boolean),
    targetResults: Number(searchParams.get("targetResults") || 100),
  };
  const draftValues = user ? savedDiscoverDraft(user.id, searchId) : null;

  useEffect(() => {
    if (searchParams.get("run") !== "1") return;
    if (handledHistoryRun.current === searchParams.toString()) return;
    handledHistoryRun.current = searchParams.toString();
    const next = new URLSearchParams(searchParams);
    next.delete("run");
    setSearchParams(next, { replace: true });
    submit(initialValues);
  }, [searchParams.get("run")]);

  const configuredProviders = capabilities.data?.providers.filter((provider) => provider.configured) ?? [];
  const providerExecutions = searchStatus.data?.providerExecutions ?? [];
  const isSearching = search.isPending || ["PENDING", "PROCESSING"].includes(searchStatus.data?.processingStatus ?? "");
  const providerFailed = providerExecutions.some((execution) => execution.status === "FAILED");
  const foundCount = source ? jobs.data?.pagination.total : searchStatus.data?.resultCount;

  return <main className="dashboard jobs-page">
    <h1>Discover</h1>
    {filtersToReview && <p className="form-error" role="status">This saved search used unsupported {filtersToReview}. Review and correct the filters before searching again.</p>}
    <SearchForm key={formKey} initialValues={draftValues ?? initialValues} availableProviders={configuredProviders} isSubmitting={search.isPending} onSubmit={submit} onChange={(values) => { if (user) rememberDiscoverDraft(user.id, searchId, values); }} />
    {capabilities.error && <p className="form-error" role="alert">Job source options could not be loaded. Search will use the configured sources.</p>}
    <div className="active-filters"><button className="button-link" onClick={() => { guard.current?.cancel(); if (user) clearDiscoverSearch(user.id); setSearchParams({ new: "1" }); }}>Clear filters</button>{location && <span className="status-badge">{location.city}</span>}{initialValues.remote && <span className="status-badge">Remote</span>}{initialValues.employmentType && <span className="status-badge">{initialValues.employmentType.replaceAll("_", " ")}</span>}{initialValues.experienceLevel && <span className="status-badge">{initialValues.experienceLevel.replaceAll("_", " ")}</span>}</div>
    {search.error && <div className="error-state" role="alert"><p>{errorMessage(search.error)}</p><button className="secondary-button" onClick={() => submit(initialValues)}>Try again</button></div>}
    {searchStatus.error && <div className="error-state" role="alert"><p>We couldn't check the search status.</p><button className="secondary-button" onClick={() => void searchStatus.refetch()}>Retry</button></div>}
    {searchStatus.data?.processingStatus === "FAILED" && !searchStatus.data.resultCount && <div className="error-state" role="alert"><p>We couldn't find jobs this time. Please try again.</p><button className="secondary-button" onClick={() => submit(initialValues)}>Retry search</button></div>}
    {jobs.error && <div className="error-state" role="alert"><p>{errorMessage(jobs.error)}</p><button className="secondary-button" onClick={() => jobs.refetch()}>Try again</button></div>}
    {searchId && ["PENDING", "PROCESSING"].includes(searchStatus.data?.processingStatus ?? "") && <div className="search-actions"><span className="muted">{searchStatus.data?.processingStatus === "PENDING" ? "Queued" : "Searching"}{searchStatus.data?.processingStartedAt ? ` · ${Math.max(0, Math.floor((Date.now() - new Date(searchStatus.data.processingStartedAt).getTime()) / 1000))}s elapsed` : ""}</span><button className="button-link" type="button" disabled={cancel.isPending} onClick={() => { if (window.confirm("Cancel this search? Results already found will remain available.")) cancel.mutate(searchId); }}>Cancel search</button></div>}
    {searchStatus.data?.processingStatus === "CANCELLED" && <p className="muted" role="status">Search cancelled. Results found before cancellation are still available.</p>}
    {cancel.error && <p className="form-error" role="alert">Could not cancel this search. Try again.</p>}
    <DiscoverResultsStatus searching={isSearching} showResults={showResults} count={foundCount} partialFailure={providerFailed && Boolean(searchStatus.data?.resultCount)} queued={searchStatus.data?.processingStatus === "PENDING"} delayed={Boolean(searchStatus.data && Date.now() - new Date(searchStatus.data.processingStartedAt ?? searchStatus.data.createdAt).getTime() > (searchStatus.data.processingStatus === "PENDING" ? 30_000 : 120_000))} />
    {searchStatus.data?.processingStatus === "COMPLETED" && jobs.data && !visibleJobs.length && (
      <ZeroResultExplanation
        query={initialValues.query}
        location={initialValues.location?.canonicalName}
        remote={initialValues.remote}
        employmentType={initialValues.employmentType}
        experienceLevel={initialValues.experienceLevel}
        executions={providerExecutions}
        onSearchAlternative={(patch) => submit({
          ...initialValues,
          query: patch.query ?? initialValues.query,
          location: patch.locationKind === "worldwide"
            ? findCanonicalLocation("", "worldwide")
            : initialValues.location,
          remote: patch.remote ?? initialValues.remote,
          employmentType: patch.clearFilters ? undefined : initialValues.employmentType,
          experienceLevel: patch.clearFilters ? undefined : initialValues.experienceLevel,
        })}
      />
    )}
    {!searchId && !search.isPending && !search.error && <div className="empty-panel"><h2>Start your search</h2><p>Choose a role and optional location to find fresh opportunities.</p></div>}
    {showResults && configuredProviders.length > 1 && providerExecutions.length > 1 ? <label className="source-filter">Filter results by source <select value={source ?? ""} onChange={(event) => setSearchParams((current) => { const next = new URLSearchParams(current); if (event.target.value) next.set("source", event.target.value); else next.delete("source"); next.set("page", "1"); return next; })}><option value="">All sources</option>{providerExecutions.filter((execution) => execution.status === "COMPLETED").map((execution) => <option key={execution.provider} value={execution.provider}>{providerLabel(execution.provider)}</option>)}</select></label> : null}
    {jobs.isLoading && showResults && <div className="result-skeletons" aria-label="Loading search results" aria-live="polite"><div /><div /><div /></div>}
    {showResults && Boolean(visibleJobs.length) && <div className="discover-split"><section ref={jobListRef} onScroll={(event) => rememberPaneScroll("list", event.currentTarget.scrollTop)} className="job-list" aria-label="Search results">{visibleJobs.map((job) => <div key={job.id} className={selectedJob?.id === job.id ? "selected-job" : ""}><JobCard onPreview={() => setSearchParams((current) => { const next = new URLSearchParams(current); next.set("jobId", job.id); return next; })} job={job} saved={savedJobIds.has(job.id)} saving={save.isPending && save.variables === job.id} onSave={() => save.mutate(job.id)} /></div>)}</section><aside ref={jobPreviewRef} onScroll={(event) => rememberPaneScroll("preview", event.currentTarget.scrollTop)} className="job-preview" aria-label="Selected job description">{selectedJob && <><p className="muted">{providerLabel(selectedJob.source)}</p><h2>{selectedJob.title}</h2><p className="muted">{selectedJob.companyName} · {selectedJob.location ?? "Location not listed"}</p>{selectedMatch.isLoading && <p className="muted">Calculating compatibility…</p>}{selectedMatch.data && <div className="preview-match"><strong>{selectedMatch.data.score}% overall suitability</strong><span>Technical compatibility: {selectedMatch.data.technicalScore === null ? "Unknown" : `${selectedMatch.data.technicalScore}%`}</span><span>Matched: {selectedMatch.data.breakdown.skills.matched.slice(0, 4).join(", ") || "None identified"}</span><span>Missing: {!selectedMatch.data.breakdown.skills.available ? "Requirements unknown" : selectedMatch.data.breakdown.skills.missing.slice(0, 4).join(", ") || "No gaps among recognized skills"}</span></div>}{selectedMatch.error && <p className="form-error" role="alert">Compatibility unavailable.</p>}<div className="job-actions"><a className="primary-button" href={selectedJob.jobUrl} target="_blank" rel="noreferrer">Apply externally ↗</a><Link className="secondary-button" to={`/jobs/${selectedJob.id}`}>Full details</Link></div><div className="preview-description"><JobDescription text={selectedJob.description} /></div></>}</aside></div>}
    {save.error && <p className="form-error" role="alert">Couldn't save this job. Please try again.</p>}
    {showResults && jobs.data?.pagination && <div className="pagination"><button className="secondary-button" disabled={page <= 1 || jobs.isFetching} onClick={() => goToPage(page - 1)}>Previous</button><span aria-current="page">Page {jobs.data.pagination.page}</span><button className="secondary-button" disabled={!jobs.data.pagination.hasNextPage || jobs.isFetching} onClick={() => goToPage(page + 1)}>Load more jobs</button></div>}
  </main>;
}
