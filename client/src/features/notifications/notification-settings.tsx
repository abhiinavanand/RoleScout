import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "../../api/notifications";

export function NotificationSettings() {
  const preferences = useQuery({ queryKey: ["notification-preferences"], queryFn: api.getNotificationPreferences, retry: false });
  return <section className="settings-section"><h2>Notifications</h2>
    {preferences.isLoading && <p role="status">Loading preferences…</p>}
    {preferences.error && <p className="form-error" role="alert">{preferences.error.message}</p>}
    {preferences.data && <PreferencesForm initial={preferences.data} />}
  </section>;
}

function PreferencesForm({ initial }: { initial: api.NotificationPreferences }) {
  const [values, setValues] = useState(initial);
  const [frequency, setFrequency] = useState<"daily" | "weekly">("weekly");
  const client = useQueryClient();
  const save = useMutation({ mutationFn: api.saveNotificationPreferences, onSuccess: (data) => {
    client.setQueryData(["notification-preferences"], data);
  } });
  const preview = useMutation({ mutationFn: api.previewDigest });
  const toggles = [
    ["newJobs", "New matching jobs"], ["searchUpdates", "Discovery completion and failures"],
    ["applicationReminders", "Application follow-ups after seven days"], ["resumeUpdates", "Resume processing updates"],
  ] as const;
  return <>
    <form onSubmit={(event) => { event.preventDefault(); save.mutate(values); }}>
      {toggles.map(([key, label]) => <label className="notification-toggle" key={key}><input type="checkbox" checked={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.checked })} /> {label}</label>)}
      <label>Minimum match score<input type="number" min={0} max={100} required value={values.minScore} onChange={(event) => setValues({ ...values, minScore: Number(event.target.value) })} /></label>
      <label>Email digest preference<select value={values.digestFrequency} onChange={(event) => setValues({ ...values, digestFrequency: event.target.value as api.NotificationPreferences["digestFrequency"] })}>
        <option value="off">Off</option><option value="daily">Daily</option><option value="weekly">Weekly</option>
      </select></label>
      <p className="muted">Email delivery is disabled. Gmail connections are never used for digests.</p>
      <button className="primary-button" disabled={save.isPending}>Save preferences</button>
      {save.isSuccess && <p role="status">Preferences saved.</p>}
      {save.error && <p className="form-error" role="alert">{save.error.message}</p>}
    </form>
    <div className="digest-preview"><h3>Digest preview</h3>
      <label>Period<select value={frequency} onChange={(event) => setFrequency(event.target.value as typeof frequency)}><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>
      <button className="secondary-button" disabled={preview.isPending} onClick={() => preview.mutate(frequency)}>Generate preview</button>
      {preview.error && <p className="form-error" role="alert">{preview.error.message}</p>}
      {preview.data && <div role="status"><p className="muted">Preview only. No email will be sent.</p>
        {preview.data.matches.map((job) => <p key={job.id}><Link to={`/jobs/${job.id}`}>{job.title}</Link> · {job.company} · {job.score}%</p>)}
        {preview.data.items.map((item) => <p key={item.id}><Link to={item.destination}>{item.title}</Link> · {item.body}</p>)}
        {!preview.data.matches.length && !preview.data.items.length && <p>No activity for this period.</p>}
      </div>}
    </div>
  </>;
}
