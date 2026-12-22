import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as scheduleApi from "../../api/discovery-schedule";
import { getProfile } from "../../api/resumes";

const emptyPreferences: scheduleApi.DiscoveryPreferences = { targetRoles: [], locations: [], experienceLevels: [] };
const split = (value: string) => [...new Set(value.split("\n").map((item) => item.trim()).filter(Boolean))];

export function ScheduleSettings() {
  const settings = useQuery({ queryKey: ["discovery-settings"], queryFn: scheduleApi.getDiscoverySettings,
    refetchInterval: (query) => query.state.data?.searchStatuses.some((status) => status === "PENDING" || status === "PROCESSING") ? 5000 : false });
  const profile = useQuery({ queryKey: ["profile"], queryFn: getProfile });
  return <section className="settings-section">
    <h2>Automatic discovery</h2>
    <p className="muted">Opt in to scheduled searches using your reviewed profile. Each run prepares up to 10 searches, subject to provider budgets. Locations and experience must match.</p>
    {settings.isLoading && <p role="status">Loading discovery settings…</p>}
    {settings.error && <p role="alert" className="form-error">{settings.error.message}</p>}
    {settings.isSuccess && !profile.isLoading && <ScheduleForm key={settings.data?.updatedAt ?? "new"} settings={settings.data}
      profilePreferences={profile.data?.profile?.preferences ?? emptyPreferences} />}
  </section>;
}

function ScheduleForm({ settings, profilePreferences }: { settings: scheduleApi.DiscoverySettings | null; profilePreferences: scheduleApi.DiscoveryPreferences }) {
  const client = useQueryClient();
  const stored = settings?.preferences ?? profilePreferences;
  // Older profiles can contain an empty preferences object.
  const initial = {
    targetRoles: Array.isArray(stored?.targetRoles) ? stored.targetRoles.filter((value) => typeof value === "string") : [],
    locations: Array.isArray(stored?.locations) ? stored.locations.filter((value) => typeof value === "string") : [],
    experienceLevels: Array.isArray(stored?.experienceLevels)
      ? stored.experienceLevels.filter((value) => ["entry", "mid", "senior"].includes(value)) : [],
  };
  const [enabled, setEnabled] = useState(settings?.enabled ?? false);
  const [paused, setPaused] = useState(settings?.paused ?? false);
  const [cadence, setCadence] = useState<scheduleApi.DiscoverySettings["cadence"]>(settings?.cadence ?? "weekly");
  const [roles, setRoles] = useState(initial.targetRoles.join("\n"));
  const [locations, setLocations] = useState(initial.locations.join("\n"));
  const [levels, setLevels] = useState(initial.experienceLevels);
  const [message, setMessage] = useState("");
  const update = (data: scheduleApi.DiscoverySettings) => {
    client.setQueryData(["discovery-settings"], data);
    setMessage("Discovery settings updated.");
  };
  const save = useMutation({ mutationFn: scheduleApi.saveDiscoverySettings, onSuccess: update });
  const run = useMutation({ mutationFn: scheduleApi.runDiscovery, onSuccess: (data) => {
    client.setQueryData(["discovery-settings"], data);
    void client.invalidateQueries({ queryKey: ["recommendations"] });
    void client.invalidateQueries({ queryKey: ["recommendation-searches"] });
    setMessage("Discovery run queued.");
  } });
  const valid = split(roles).length > 0 && split(locations).length > 0 && levels.length > 0
    && split(roles).length <= 3 && split(locations).length <= 3;
  const busy = save.isPending || run.isPending;
  const date = (value: string | null) => value ? new Date(value).toLocaleString() : "None";
  return <form className="discovery-schedule-form" onSubmit={(event) => {
    event.preventDefault();
    if (!valid) return;
    setMessage("");
    save.mutate({ enabled, paused, cadence, preferences: { targetRoles: split(roles), locations: split(locations), experienceLevels: levels } });
  }}>
    <div className="settings-row"><label><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Enable schedule</label>
      <label><input type="checkbox" checked={paused} onChange={(event) => setPaused(event.target.checked)} disabled={!enabled} /> Pause schedule</label></div>
    <label>Frequency<select value={cadence} onChange={(event) => setCadence(event.target.value as typeof cadence)}>
      <option value="daily">Daily</option><option value="three_days">Every three days</option><option value="weekly">Weekly</option>
    </select></label>
    <label>Target roles, one per line (up to 3)<textarea value={roles} onChange={(event) => setRoles(event.target.value)} required /></label>
    <label>Locations, one per line (up to 3)<textarea value={locations} onChange={(event) => setLocations(event.target.value)} placeholder="Bengaluru, India" required /></label>
    <fieldset><legend>Experience preferences</legend>{(["entry", "mid", "senior"] as const).map((level) => <label key={level}>
      <input type="checkbox" checked={levels.includes(level)} onChange={(event) => setLevels(event.target.checked ? [...levels, level] : levels.filter((item) => item !== level))} /> {level}
    </label>)}</fieldset>
    <div className="job-actions"><button className="primary-button" disabled={!valid || busy}>Save schedule</button>
      <button type="button" className="secondary-button" disabled={!settings || busy || settings.discoveryPaused} onClick={() => { setMessage(""); run.mutate(); }}>Run now</button></div>
    {settings && <div className="muted" role="status">
      <p>{settings.enabled ? settings.paused ? "Paused" : "Enabled" : "Disabled"} · Last run {date(settings.lastRunAt)} · Next run {date(settings.nextRunAt)}</p>
      <p>{settings.newJobs} new jobs in the last run{settings.lastStatus ? ` · ${settings.lastStatus}` : ""}{settings.searchStatuses.length ? ` · ${[...new Set(settings.searchStatuses)].join(", ")}` : ""}</p>
      {settings.discoveryPaused && <p>Discovery processing is currently paused.</p>}
    </div>}
    {message && <p role="status">{message}</p>}
    {(save.error || run.error) && <p className="form-error" role="alert">{save.error?.message ?? run.error?.message}</p>}
  </form>;
}
