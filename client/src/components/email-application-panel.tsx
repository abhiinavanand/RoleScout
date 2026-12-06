import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as emailApi from "../api/email-applications";
import * as googleApi from "../api/google";
import * as resumeApi from "../api/resumes";

export function EmailApplicationPanel({ jobId }: { jobId: string }) {
  const client = useQueryClient();
  const state = useQuery({ queryKey: ["email-application", jobId], queryFn: () => emailApi.getEmailApplication(jobId) });
  const google = useQuery({ queryKey: ["google-connections"], queryFn: googleApi.getGoogleConnections });
  const resumes = useQuery({ queryKey: ["resumes"], queryFn: resumeApi.listResumes });
  const [resumeId, setResumeId] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [coverLetter, setCoverLetter] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState("");
  const draft = state.data?.draft;
  useEffect(() => {
    if (!draft) return;
    setResumeId(draft.resumeId);
    setSubject(draft.subject);
    setEmailBody(draft.emailBody);
    setCoverLetter(draft.coverLetter);
  }, [draft?.id]);
  const refresh = () => client.invalidateQueries({ queryKey: ["email-application", jobId] });
  const generate = useMutation({ mutationFn: () => emailApi.generateEmailApplication(jobId, resumeId), onSuccess: ({ draft: generated }) => { setSubject(generated.subject); setEmailBody(generated.emailBody); setCoverLetter(generated.coverLetter); setNotice("Draft prepared. Review and save it before sending."); void refresh(); } });
  const save = useMutation({ mutationFn: () => emailApi.updateEmailApplication(jobId, { subject, emailBody, coverLetter, resumeId }), onSuccess: () => { setNotice("Draft saved."); void refresh(); } });
  const send = useMutation({ mutationFn: () => emailApi.sendEmailApplication(jobId, draft?.recipientEmail ?? ""), onSuccess: () => { setConfirmed(false); setNotice("Application email sent and tracked."); void refresh(); void client.invalidateQueries({ queryKey: ["applications"] }); void client.invalidateQueries({ queryKey: ["recommendations"] }); } });
  const dirty = Boolean(draft && (draft.subject !== subject || draft.emailBody !== emailBody || draft.coverLetter !== coverLetter || draft.resumeId !== resumeId));
  if (state.isLoading) return <section className="panel"><h2>Email application</h2><p className="muted">Checking email application availability…</p></section>;
  if (state.error) return <section className="panel"><h2>Email application</h2><p className="form-error" role="alert">Could not load email application status.</p><button className="secondary-button" onClick={() => void state.refetch()}>Retry</button></section>;
  if (!state.data?.supported) return <section className="panel"><h2>Email application</h2><p className="muted">No verified employer application email is available for this job. Use the external application link above.</p></section>;
  return <section className="panel"><h2>Email application</h2><p className="muted">Verified recipient: <strong>{state.data.recipientEmail}</strong>. RoleScout will send only after you review and confirm.</p>
    {google.isLoading && <p className="muted">Checking Gmail connection…</p>}
    {!google.isLoading && !google.data?.gmail.connected && <p className="muted"><Link to="/settings">Connect Gmail</Link> before sending.</p>}
    {resumes.error && <p className="form-error" role="alert">Could not load resume attachments.</p>}
    <label>Attach resume<select value={resumeId ?? ""} onChange={(event) => setResumeId(event.target.value || null)} disabled={draft?.status !== undefined && draft.status !== "DRAFT"}><option value="">No attachment</option>{resumes.data?.resumes.filter((resume) => resume.processingStatus === "COMPLETED").map((resume) => <option key={resume.id} value={resume.id}>{resume.originalFileName}</option>)}</select></label>
    {(!draft || (draft.status === "DRAFT" && draft.resumeId !== resumeId)) && <button className="secondary-button" disabled={generate.isPending || resumes.isLoading} onClick={() => generate.mutate()}>{generate.isPending ? "Preparing with Gemini…" : draft ? "Regenerate for selected resume" : "Prepare email and cover letter"}</button>}
    {draft && <><p className="muted">Status: {draft.status === "UNKNOWN" ? "Send outcome unknown — check Gmail Sent before taking any further action" : draft.status.toLowerCase()}{draft.sentAt ? ` · ${new Date(draft.sentAt).toLocaleString()}` : ""}</p>{draft.gmailMessageId && <p className="muted">Gmail message ID: {draft.gmailMessageId}</p>}
      <label>Subject<input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={200} disabled={draft.status !== "DRAFT"} /></label>
      <label>Email message<textarea value={emailBody} onChange={(event) => setEmailBody(event.target.value)} rows={8} maxLength={12000} disabled={draft.status !== "DRAFT"} /></label>
      <label>Cover letter<textarea value={coverLetter} onChange={(event) => setCoverLetter(event.target.value)} rows={10} maxLength={12000} disabled={draft.status !== "DRAFT"} /></label>
      {draft.status === "DRAFT" && <><button className="secondary-button" disabled={save.isPending || !dirty || draft.resumeId !== resumeId || !subject.trim() || !emailBody.trim() || !coverLetter.trim()} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save draft"}</button><label><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> I reviewed the message, attachment and recipient {draft.recipientEmail}, and confirm sending this application.</label><button className="primary-button" disabled={!confirmed || dirty || !google.data?.gmail.connected || send.isPending} onClick={() => send.mutate()}>{send.isPending ? "Sending…" : "Send application email"}</button></>}
    </>}
    {notice && <p className="success-message" role="status">{notice}</p>}
    {(generate.error || save.error || send.error) && <p className="form-error" role="alert">{generate.error?.message ?? save.error?.message ?? send.error?.message}</p>}
  </section>;
}
