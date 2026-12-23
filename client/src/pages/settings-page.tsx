import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as jobsApi from "../api/jobs";
import * as settingsApi from "../api/settings";
import * as googleApi from "../api/google";
import { accentChoices, appearanceModes, applyAppearancePreferences, getAppearancePreferences } from "../features/appearance/appearance";
import { ScheduleSettings } from "../features/discovery/schedule-settings";
import { DiscoveryUsage } from "../features/discovery/discovery-usage";
import { NotificationSettings } from "../features/notifications/notification-settings";

export function SettingsPage() {
  const client = useQueryClient();
  const location = useLocation();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [revokeWarning, setRevokeWarning] = useState(false);
  const [appearance, setAppearance] = useState(getAppearancePreferences);
  function updateAppearance(next: typeof appearance) {
    setAppearance(next);
    applyAppearancePreferences(next);
  }
  const oauthResult = new URLSearchParams(location.search).get("oauth");
  const google = useQuery({ queryKey: ["google-connections"], queryFn: googleApi.getGoogleConnections });
  const disconnect = useMutation({ mutationFn: googleApi.disconnectGmail, onSuccess: (result) => { setRevokeWarning(!result.revocationConfirmed); void client.invalidateQueries({ queryKey: ["google-connections"] }); } });
  const unlink = useMutation({ mutationFn: googleApi.unlinkGoogle, onSuccess: () => client.invalidateQueries({ queryKey: ["google-connections"] }) });
  const password = useMutation({ mutationFn: googleApi.setPassword, onSuccess: () => { setCurrentPassword(""); setNewPassword(""); } });
  const providers = useQuery({ queryKey: ["job-provider-capabilities"], queryFn: jobsApi.getProviderCapabilities });
  const integrations = useQuery({ queryKey: ["integration-status"], queryFn: settingsApi.getIntegrationStatus });
  const ai = integrations.data?.ai;

  return <main className="dashboard settings-page">
    <h1>Settings</h1>
    <p className="lead">Appearance, connections, and integration status.</p>
    <ScheduleSettings />
    <NotificationSettings />
    <section className="settings-section" aria-labelledby="appearance-heading"><h2 id="appearance-heading">Appearance</h2><p className="muted">Your choices are saved in this browser.</p><div className="appearance-controls">
      <div className="appearance-control"><span>Theme</span><div className="appearance-options" role="group" aria-label="Color theme">{appearanceModes.map((mode) => <button key={mode} type="button" className="appearance-option" aria-pressed={appearance.mode === mode} onClick={() => updateAppearance({ ...appearance, mode })}>{mode === "amoled" ? "AMOLED" : mode[0].toUpperCase() + mode.slice(1)}</button>)}</div></div>
      <div className="appearance-control"><span>Accent color</span><div className="appearance-options" role="group" aria-label="Accent color">{accentChoices.map((accent) => <button key={accent} type="button" className="appearance-option" aria-pressed={appearance.accent === accent} onClick={() => updateAppearance({ ...appearance, accent })}><span className={`appearance-swatch appearance-swatch-${accent}`} aria-hidden="true" />{accent[0].toUpperCase() + accent.slice(1)}</button>)}</div></div>
    </div></section>
    <section className="settings-section"><h2>Google account and Gmail</h2>
      {google.isLoading && <p className="muted">Checking Google connections…</p>}
      {google.error && <p className="form-error" role="alert">Could not load Google connection status.</p>}
      {oauthResult && <p className={oauthResult === "connected" || oauthResult === "gmail_connected" ? "success-message" : "form-error"} role="status">{oauthResult === "connected" ? "Google account linked." : oauthResult === "gmail_connected" ? "Gmail connected for sending." : "Google authorization did not complete. Please try again."}</p>}
      {google.data && <><div className="settings-row"><div><strong>Google sign-in</strong><small>{google.data.google.linked ? google.data.google.email : "No Google account linked"}</small></div>{google.data.google.linked ? <button className="secondary-button" onClick={() => unlink.mutate()} disabled={unlink.isPending}>Unlink</button> : google.data.signInConfigured ? <a className="secondary-button" href="/api/v1/auth/google/link">Link Google</a> : <span className="muted">Not configured</span>}</div>
        <div className="settings-row"><div><strong>Gmail send</strong><small>{google.data.gmail.connected ? google.data.gmail.email : "No Gmail account connected"}</small><small>Only send permission is requested; RoleScout does not read your mailbox.</small></div>{google.data.gmail.connected ? <button className="secondary-button" onClick={() => disconnect.mutate()} disabled={disconnect.isPending}>Disconnect Gmail</button> : google.data.gmailConfigured ? <a className="secondary-button" href="/api/v1/gmail/connect">Connect Gmail</a> : <span className="muted">Not configured</span>}</div></>}
      {(disconnect.error || unlink.error) && <p className="form-error" role="alert">{disconnect.error?.message ?? unlink.error?.message}</p>}
      {revokeWarning && <p className="form-error" role="alert">Gmail was disconnected locally, but Google did not confirm token revocation. Revoke RoleScout access in your Google Account security settings.</p>}
      <form onSubmit={(event) => { event.preventDefault(); password.mutate({ currentPassword: currentPassword || undefined, newPassword }); }}><h3>Set or change password</h3><p className="muted">Google-created accounts can set a password before unlinking Google. Existing password accounts must enter their current password.</p><div className="profile-grid"><label>Current password<input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" /></label><label>New password<input type="password" minLength={8} maxLength={200} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" required /></label></div><button className="secondary-button" disabled={password.isPending}>Save password</button>{password.error && <p className="form-error" role="alert">{password.error.message}</p>}{password.isSuccess && <p className="success-message" role="status">Password saved.</p>}</form>
    </section>
    <section className="settings-section"><h2>Job sources</h2>
      {providers.isLoading && <p className="muted">Checking job sources…</p>}
      {providers.error && <p className="form-error" role="alert">Could not load job source status.</p>}
      {providers.data?.providers.map((provider) => <div className="settings-row" key={provider.provider}>
        <div><strong>{provider.name}</strong><small>{provider.geography}</small>{provider.missingConfiguration.length > 0 && <small>Set {provider.missingConfiguration.join(", ")} in server/.env</small>}{provider.lastExecution && <small>Last local search: {provider.lastExecution.status.toLowerCase()} · {provider.lastExecution.resultCount} fetched</small>}</div>
        <span className={provider.configured ? "status-completed" : "muted"}>{provider.status === "ready" ? "Configured" : provider.status === "invalid_configuration" ? "Invalid configuration" : "Not configured"}</span>
      </div>)}
      <p className="muted">Configured means ready to attempt a search; live provider behavior has not been verified here.</p>
      {integrations.data?.discovery && <DiscoveryUsage usage={integrations.data.discovery} />}
    </section>
    <section className="settings-section"><h2>AI analysis</h2>
      {integrations.isLoading && <p className="muted">Checking AI configuration…</p>}
      {integrations.error && <p className="form-error" role="alert">Could not load AI status.</p>}
      {ai && <><div className="settings-row"><div><strong>{ai.provider === "none" ? "Deterministic analysis" : ai.provider === "openai" ? "OpenAI" : "Gemini"}</strong><small>{ai.configured ? `${ai.model} · resume analysis enabled` : "Resume analysis uses the deterministic fallback"}</small>{ai.missingConfiguration.length > 0 && <small>Set {ai.missingConfiguration.join(", ")} in server/.env</small>}</div><span>{ai.configured ? "Configured" : "Not configured"}</span></div>
        <div className="settings-row"><div><strong>Resume analysis budget</strong><small>{ai.resume.requests} requests · {ai.resume.inputTokens} input tokens · {ai.resume.outputTokens} output tokens today</small></div><span>{ai.resume.remaining} of {ai.resume.dailyLimit} left</span></div>
        <div className="settings-row"><div><strong>Job requirement analysis</strong><small>{ai.jobAnalysisEnabled ? "Enabled" : "Disabled"} · {ai.job.requests} requests today</small></div><span>{ai.job.remaining} of {ai.job.dailyLimit} left</span></div></>}
      {ai && <div className="settings-row"><div><strong>Application draft AI budget</strong><small>{ai.application.requests} requests · {ai.application.inputTokens} input tokens · {ai.application.outputTokens} output tokens today</small></div><span>{ai.application.remaining} of {ai.application.dailyLimit} left</span></div>}
    </section>
    <section className="settings-section"><h2>Locations</h2>{integrations.data && <div className="settings-row"><div><strong>Worldwide autocomplete</strong><small>{integrations.data.locations.configured ? `Local GeoNames data · ${integrations.data.locations.count.toLocaleString()} locations${integrations.data.locations.defaultCountryCode ? ` · Account default: ${integrations.data.locations.defaultCountryCode}` : ""}` : "Import a local GeoNames dataset to enable suggestions"}</small>{integrations.data.locations.missingConfiguration.length > 0 && <small>Set {integrations.data.locations.missingConfiguration.join(", ")} in server/.env</small>}</div><span>{integrations.data.locations.configured ? "Configured" : "Not configured"}</span></div>}</section>
  </main>;
}
