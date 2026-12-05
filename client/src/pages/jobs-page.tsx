import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as jobsApi from "../api/jobs";
import * as applicationsApi from "../api/applications";
import { JobCard } from "../components/job-card";
import { SearchForm } from "../components/search-form";
import { LoadingSpinner } from "../components/loading-spinner";
import { createSearchParams, readSearchParams, type SearchFormValues } from "../features/jobs/search-params";

const pageSize = 10;

function errorMessage(error: Error) {
  return error.message || "Couldn't reach RoleScout. Check your connection and try again.";
}

export function JobsPage() {
  const [params, setParams] = useSearchParams();
  const initialValues = readSearchParams(params);
  const searchId = params.get("searchId");
  const requestedPage = Number(params.get("page") ?? "1");
  const page = Number.isInteger(requestedPage) ? Math.min(100, Math.max(1, requestedPage)) : 1;
  const client = useQueryClient();
  const search = useMutation({ mutationFn: ({ input }: { input: jobsApi.JobSearchInput; displayLocation?: string }) => jobsApi.searchJobs(input) });
  const searchStatus = useQuery({
    queryKey: ["search-status", searchId],
    queryFn: () => jobsApi.getSearchStatus(searchId!),
    enabled: Boolean(searchId),
    refetchInterval: ({ state }) => state.status === "error" || ["COMPLETED", "FAILED"].includes(state.data?.processingStatus ?? "") ? false : 2000,
  });
  const completed = searchStatus.data?.processingStatus === "COMPLETED";
  const jobs = useQuery({
    queryKey: ["jobs", "search", searchId, page],
    queryFn: () => jobsApi.listJobs({ searchId: searchId!, page, limit: pageSize }),
    enabled: Boolean(searchId) && completed,
  });
  const saved = useQuery({ queryKey: ["saved-jobs"], queryFn: applicationsApi.listSavedJobs });
  const save = useMutation({
    mutationFn: applicationsApi.saveJob,
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["saved-jobs"] }),
        client.invalidateQueries({ queryKey: ["recommendations"] }),
      ]);
    },
  });
  const savedJobIds = new Set(saved.data?.items.map((item) => item.job.id));
  const showResults = !search.isPending && !search.error && completed;
  const processing = searchId && !searchStatus.isError && !completed && searchStatus.data?.processingStatus !== "FAILED";

  function runSearch(input: jobsApi.JobSearchInput, displayLocation = input.location) {
    search.mutate({ input, displayLocation }, {
      onSuccess: ({ searchId: nextId }) => {
        const nextParams = createSearchParams({ ...input, location: displayLocation });
        nextParams.set("searchId", nextId);
        setParams(nextParams);
        void client.invalidateQueries({ queryKey: ["searches"] });
      },
    });
  }

  function submit(values: SearchFormValues) {
    const remoteLocation = values.location?.city === "Remote";
    runSearch({
      query: values.query,
      location: remoteLocation ? values.location?.country : values.location?.canonicalName,
      remote: remoteLocation || values.remote,
      employmentType: values.employmentType,
      experienceLevel: values.experienceLevel,
      page: 1,
      limit: 20,
    }, values.location?.canonicalName);
  }

  function goToPage(nextPage: number) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("page", String(nextPage));
      return next;
    });
  }

  // Pagination changes the result page while leaving any unsubmitted form edits intact.
  const formParams = new URLSearchParams(params);
  formParams.delete("page");

  return <main id="main-content" tabIndex={-1} className="dashboard jobs-page">
    <h1>Jobs</h1>
    <p className="lead">Search for roles by keyword, location, and work preferences.</p>
    <SearchForm key={formParams.toString()} initialValues={initialValues} isSubmitting={search.isPending} onSubmit={submit} />
    {search.error && <div className="error-state" role="alert">
      <p>{errorMessage(search.error)}</p>
      <button className="secondary-button" onClick={() => search.variables && runSearch(search.variables.input, search.variables.displayLocation)}>Retry search</button>
    </div>}
    {(search.isPending || (!search.error && processing)) && <div className="status-panel" role="status">
      <LoadingSpinner label="Searching" /><div><h2>Searching for jobs</h2><p>Looking for openings that fit your search.</p></div>
    </div>}
    {!search.isPending && !search.error && searchStatus.error && <div className="error-state" role="alert">
      <p>Couldn't check this search. {errorMessage(searchStatus.error)}</p>
      <button className="secondary-button" onClick={() => void searchStatus.refetch()}>Retry status check</button>
    </div>}
    {!search.isPending && !search.error && searchStatus.data?.processingStatus === "FAILED" && <div className="error-state" role="alert">
      <p>Job discovery couldn't complete. Submit the search again to retry.</p>
    </div>}
    {!searchId && !search.isPending && !search.error && <div className="empty-panel">
      <h2>{initialValues.query ? "Ready to search" : "Start your search"}</h2>
      <p>{initialValues.query ? "Review your filters and select Search jobs." : "Enter a role and choose a location to see available jobs."}</p>
    </div>}
    {showResults && <section aria-labelledby="results-heading" aria-busy={jobs.isPending}>
      <div className="section-heading">
        <h2 id="results-heading">Search results</h2>
        {jobs.data && <span className="muted">{jobs.data.pagination.total ?? jobs.data.jobs.length} jobs</span>}
      </div>
      {jobs.isPending && <p role="status">Loading results…</p>}
      {jobs.error && <div className="error-state" role="alert"><p>{errorMessage(jobs.error)}</p>
        <button className="secondary-button" onClick={() => void jobs.refetch()}>Retry results</button></div>}
      {!!jobs.data?.jobs.length && saved.isError && <div className="error-state" role="alert">
        <p>Couldn't load saved jobs.</p><button className="secondary-button" onClick={() => void saved.refetch()}>Retry</button>
      </div>}
      {jobs.data && !jobs.data.jobs.length && <div className="empty-panel">
        <h3>{page > 1 ? "No jobs on this page" : "No matching jobs found"}</h3>
        <p>{page > 1 ? "Return to the first page to see available results." : "Try a broader job title, another location, or fewer filters."}</p>
        {page > 1 && <button className="secondary-button" onClick={() => goToPage(1)}>First page</button>}
      </div>}
      <div className="job-list">{jobs.data?.jobs.map((job) => <JobCard key={job.id} job={job}
        saved={savedJobIds.has(job.id)} saving={save.isPending && save.variables === job.id}
        saveDisabled={!saved.isSuccess || save.isPending} onSave={() => save.mutate(job.id)}
        returnTo={`/jobs?${params}`} saveError={save.isError && save.variables === job.id} />)}</div>
      {jobs.data && (page > 1 || jobs.data.pagination.hasNextPage) && <nav className="pagination" aria-label="Search result pages">
        <button className="secondary-button" disabled={page <= 1} onClick={() => goToPage(page - 1)}>Previous</button>
        <span aria-current="page">Page {jobs.data.pagination.page}</span>
        <button className="secondary-button" disabled={!jobs.data.pagination.hasNextPage || page >= 100} onClick={() => goToPage(page + 1)}>Next</button>
      </nav>}
    </section>}
  </main>;
}
