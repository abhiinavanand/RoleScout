import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as applicationsApi from "../api/applications";
import { ApplicationEditForm } from "../components/application-edit-form";
import type { Job } from "../api/jobs";

type ApplicationInput = Partial<Pick<applicationsApi.Application, "status" | "appliedAt" | "notes">>;

const labels: Record<applicationsApi.ApplicationStatus, string> = {
  SAVED: "Saved",
  APPLIED: "Applied",
  SCREENING: "Screening",
  INTERVIEW: "Interview",
  OFFER: "Offer",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
};

function JobHeading({ job }: { job: Job }) {
  return <>
    <h4><Link to={`/jobs/${job.id}`}>{job.title}</Link></h4>
    <p className="muted">{job.companyName}{job.location ? ` · ${job.location}` : ""}</p>
  </>;
}

export function ApplicationsPage() {
  const client = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const applications = useQuery({ queryKey: ["applications"], queryFn: () => applicationsApi.listApplications() });
  const savedJobs = useQuery({ queryKey: ["saved-jobs"], queryFn: applicationsApi.listSavedJobs });

  function refreshTracker() {
    return Promise.all([
      client.invalidateQueries({ queryKey: ["applications"] }),
      client.invalidateQueries({ queryKey: ["saved-jobs"] }),
      client.invalidateQueries({ queryKey: ["recommendations"] }),
    ]);
  }

  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: ApplicationInput }) => applicationsApi.updateApplication(id, input),
    onSuccess: async ({ application }) => {
      await refreshTracker();
      setEditingId(null);
      setAnnouncement(`Updated ${application.job.title}. Current stage: ${labels[application.status]}.`);
    },
  });
  const remove = useMutation({
    mutationFn: applicationsApi.deleteApplication,
    onSuccess: async () => {
      await refreshTracker();
      setAnnouncement("Application deleted.");
    },
  });
  const track = useMutation({
    mutationFn: (jobId: string) => applicationsApi.createApplication({ jobId, status: "SAVED", appliedAt: null, notes: null }),
    onSuccess: async ({ application }) => {
      await refreshTracker();
      setAnnouncement(`Tracking ${application.job.title}.`);
    },
  });

  const items = applications.data?.items ?? [];
  const trackedJobIds = new Set(items.map((item) => item.job.id));
  const untrackedSavedJobs = (savedJobs.data?.items ?? []).filter((item) => !trackedJobIds.has(item.job.id));
  const loaded = applications.isSuccess && savedJobs.isSuccess;
  const hasAnyData = items.length > 0 || untrackedSavedJobs.length > 0;

  return <main id="main-content" tabIndex={-1} className="dashboard">
    <h1>Application tracker</h1>
    <p className="sr-only" role="status">{announcement}</p>
    <p className="lead">Review saved jobs and update your progress as applications move through the pipeline.</p>
    {(applications.isPending || savedJobs.isPending) && <p className="muted" role="status">Loading your tracker…</p>}
    {(applications.error || savedJobs.error) && <div className="error-state" role="alert">
      <p>Couldn't load your tracker.</p>
      <button className="secondary-button" onClick={() => { void applications.refetch(); void savedJobs.refetch(); }}>Retry</button>
    </div>}
    {loaded && !hasAnyData && <div className="empty-panel">
      <h2>No jobs tracked yet</h2><p>Save a job to add it to your tracker.</p><Link className="primary-button" to="/jobs">Find jobs</Link>
    </div>}
    {loaded && hasAnyData && <section className="saved-jobs-section" aria-labelledby="saved-jobs-heading">
      <div className="section-heading">
        <h2 id="saved-jobs-heading">Saved jobs</h2><span className="muted">{untrackedSavedJobs.length} ready to track</span>
      </div>
      {!untrackedSavedJobs.length ? <p className="compact-empty">No saved jobs are waiting to be tracked.</p> :
        <div className="saved-job-grid">{untrackedSavedJobs.map(({ id, job }) => <article className="saved-job-card" key={id}>
          <div><h3><Link to={`/jobs/${job.id}`}>{job.title}</Link></h3><p className="muted">{job.companyName}{job.location ? ` · ${job.location}` : ""}</p></div>
          <button className="primary-button" onClick={() => track.mutate(job.id)} disabled={track.isPending}>
            {track.isPending && track.variables === job.id ? "Tracking…" : "Track application"}
          </button>
          {track.isError && track.variables === job.id && <p className="form-error" role="alert">Couldn't track this job. Try again.</p>}
        </article>)}</div>}
    </section>}
    {loaded && hasAnyData && <section aria-labelledby="pipeline-heading">
      <div className="section-heading pipeline-heading">
        <h2 id="pipeline-heading">Application pipeline</h2><span className="muted">{applications.data.total} tracked</span>
      </div>
      {applications.data.total > items.length && <p className="muted">Showing the latest {items.length} applications.</p>}
      <div className="application-board">{applicationsApi.statuses.map((status) => {
        const statusItems = items.filter((item) => item.status === status);
        return <section className="application-column" key={status}>
          <h3>{labels[status]} <span aria-label={`${statusItems.length} applications`}>{statusItems.length}</span></h3>
          {!statusItems.length && <p className="compact-empty">No applications</p>}
          {statusItems.map((item) => {
            const editing = editingId === item.id;
            const updateError = update.isError && update.variables.id === item.id ? update.error : undefined;
            return <article className="application-card" key={item.id}>
              <JobHeading job={item.job} />
              {item.appliedAt && <p className="muted">Applied {new Date(item.appliedAt).toLocaleDateString(undefined, { timeZone: "UTC" })}</p>}
              {item.notes && !editing && <p className="application-notes">{item.notes}</p>}
              {editing ? <ApplicationEditForm application={item}
                onSave={(input) => update.mutate({ id: item.id, input })}
                onCancel={() => { setEditingId(null); update.reset(); }}
                isSaving={update.isPending} error={updateError} /> : <>
                <label>Move to stage
                  <select value={item.status} aria-label={`Status for ${item.job.title}`} disabled={update.isPending}
                    onChange={(event) => {
                      const next = applicationsApi.statuses.find((option) => option === event.target.value);
                      if (next) update.mutate({ id: item.id, input: { status: next } });
                    }}>
                    {applicationsApi.statuses.map((option) => <option key={option} value={option}>{labels[option]}</option>)}
                  </select>
                </label>
                <div className="application-card-actions">
                  <button className="button-link" disabled={update.isPending} onClick={() => { update.reset(); setEditingId(item.id); }}>Edit details</button>
                  <button className="button-link" onClick={() => remove.mutate(item.id)} disabled={remove.isPending || update.isPending}>
                    {remove.isPending && remove.variables === item.id ? "Deleting…" : "Delete"}
                  </button>
                </div>
                {updateError && <p className="form-error" role="alert">Couldn't update this application. Try again.</p>}
              </>}
              {remove.isError && remove.variables === item.id && <p className="form-error" role="alert">Couldn't delete this application. Try again.</p>}
            </article>;
          })}
        </section>;
      })}</div>
    </section>}
  </main>;
}
