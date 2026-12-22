import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import * as resumeApi from "../api/resumes";

function ResumeFactsSummary({ facts }: { facts: resumeApi.ResumeFacts }) {
  const professionalExperience = facts.experience.filter((item) => !facts.internships.some((internship) => internship.role === item.role && internship.company === item.company));
  const groups = [
    ["Technical skills", facts.technicalSkills],
    ["Soft skills", facts.softSkills],
    ["Languages", facts.programmingLanguages],
    ["Frameworks", facts.frameworks],
    ["Tools", facts.tools],
    ["Relevant roles", facts.relevantRoles],
    ["Education", facts.education],
    ["Projects", facts.projects],
    ["Certifications", facts.certifications],
    ["Achievements", facts.achievements ?? []],
  ] as const;
  return <div><h3>Extracted details to review</h3>{facts.professionalSummary && <p>{facts.professionalSummary}</p>}{groups.filter(([, values]) => values.length > 0).map(([label, values]) => <p key={label}><strong>{label}:</strong> {values.join(", ")}</p>)}{professionalExperience.length > 0 && <p><strong>Professional employment:</strong> {professionalExperience.map((item) => `${item.role}${item.company ? ` at ${item.company}` : ""}`).join(", ")}</p>}{facts.internships.length > 0 && <p><strong>Internships:</strong> {facts.internships.map((item) => `${item.role}${item.company ? ` at ${item.company}` : ""}`).join(", ")}</p>}{facts.yearsOfExperience !== null && <p><strong>Years of experience:</strong> {facts.yearsOfExperience}</p>}{facts.seniority && <p><strong>Seniority stated in headline:</strong> {facts.seniority}</p>}<p className="muted">Review and correct these facts in your profile.</p>{Boolean(facts.suggestedRoles?.length || facts.searchKeywords?.length || facts.experienceLevel) && <div className="resume-suggestions"><h3>Suggestions to review</h3>{Boolean(facts.suggestedRoles?.length) && <p><strong>Suggested roles:</strong> {facts.suggestedRoles?.join(", ")}</p>}{Boolean(facts.searchKeywords?.length) && <p><strong>Search keywords:</strong> {facts.searchKeywords?.join(", ")}</p>}{facts.experienceLevel && <p><strong>Suggested experience level:</strong> {facts.experienceLevel}</p>}<p className="muted">Suggestions are not verified qualifications. Add useful roles and locations in your profile preferences.</p></div>}</div>;
}

export function ResumePage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const [message, setMessage] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [processingResumeId, setProcessingResumeId] = useState<string | null>(null);
  const resumes = useQuery({ queryKey: ["resumes"], queryFn: resumeApi.listResumes });
  const profile = useQuery({ queryKey: ["profile"], queryFn: resumeApi.getProfile });
  const activeResume = resumes.data?.resumes.find((resume) => resume.id === resumes.data.activeResumeId);
  const analysis = useQuery({ queryKey: ["resume-analysis", activeResume?.id], queryFn: () => resumeApi.getResumeAnalysis(activeResume?.id ?? ""), enabled: Boolean(activeResume) });
  const upload = useMutation({
    mutationFn: (file: File) => resumeApi.uploadResume(file),
    onSuccess: (data) => { setMessage("Processing resume..."); setProcessingResumeId(data.resume.id); client.invalidateQueries({ queryKey: ["resumes"] }); },
  });
  const status = useQuery({ queryKey: ["resume-status", processingResumeId], queryFn: () => resumeApi.getResumeStatus(processingResumeId ?? ""), enabled: Boolean(processingResumeId), refetchInterval: (query) => ["COMPLETED", "FAILED"].includes(query.state.data?.processingStatus ?? "") ? false : 2000 });
  useEffect(() => {
    if (status.data?.processingStatus === "COMPLETED") {
      setMessage("Resume processed and profile updated.");
      client.invalidateQueries({ queryKey: ["profile"] });
      client.invalidateQueries({ queryKey: ["resumes"] });
      client.invalidateQueries({ queryKey: ["resume-analysis"] });
    }
  }, [status.data?.processingStatus, client]);
  const reanalyze = useMutation({ mutationFn: () => resumeApi.reparseProfile(true), onSuccess: () => { setMessage("Resume reanalyzed. Manual profile corrections were preserved."); client.invalidateQueries({ queryKey: ["profile"] }); client.invalidateQueries({ queryKey: ["resume-analysis"] }); client.invalidateQueries({ queryKey: ["recommendations"] }); client.invalidateQueries({ queryKey: ["profile-search-plan"] }); } });
  const remove = useMutation({ mutationFn: resumeApi.deleteResume, onSuccess: () => { setMessage("Resume deleted."); client.invalidateQueries({ queryKey: ["resumes"] }); } });
  function handleFile(file: File | undefined) {
    if (!file) return;
    if (!["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(file.type)) {
      setMessage("Choose a PDF or DOCX file.");
      return;
    }
    upload.mutate(file);
  }
  return <main className="dashboard"><h1>Resume</h1><p className="lead">Upload a PDF or DOCX up to 10 MB. RoleScout extracts text and builds an editable profile.</p><section className="empty-panel"><input ref={inputRef} hidden type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => handleFile(event.target.files?.[0])} /><div className={`upload-zone${dragOver ? " drag-over" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={(event) => { event.preventDefault(); setDragOver(false); handleFile(event.dataTransfer.files[0]); }}><h2>Drop your resume here</h2><button className="primary-button" onClick={() => inputRef.current?.click()} disabled={upload.isPending}>{upload.isPending ? "Uploading..." : "Choose file"}</button><p>PDF or DOCX · 10 MB maximum</p></div>{(message || upload.error || status.error || status.data?.processingStatus === "FAILED") && <p className={upload.error || status.error || status.data?.processingStatus === "FAILED" ? "form-error" : "success-message"} role="status">{upload.error?.message ?? status.error?.message ?? (status.data?.processingStatus === "FAILED" ? "Resume processing failed; your earlier matching profile is unchanged." : message)}</p>}<div className="resume-list">{resumes.isLoading && <p className="muted">Loading resumes...</p>}{resumes.error && <p className="form-error" role="alert">{resumes.error.message}</p>}{!resumes.isLoading && !resumes.data?.resumes.length && <p className="muted">No resume uploaded yet.</p>}{resumes.data?.resumes.map((resume) => <article className="resume-row" id={`resume-${resume.id}`} key={resume.id}><div><strong>{resume.originalFileName}</strong>{resume.id === resumes.data.activeResumeId && <span className="status-badge">Active for matching</span>}<p className="muted">{new Date(resume.createdAt).toLocaleDateString()} · {(resume.fileSize / 1024 / 1024).toFixed(2)} MB · {processingResumeId === resume.id ? status.data?.processingStatus ?? resume.processingStatus : resume.processingStatus}</p></div><button className="button-link" onClick={() => remove.mutate(resume.id)} disabled={remove.isPending}>Delete</button></article>)}</div></section><section className="panel resume-profile">{activeResume && <p className="muted">Matching uses your editable candidate profile based on {activeResume.originalFileName}.</p>}{analysis.data?.analysis && <p className="muted">Active analysis: {analysis.data.analysis.source === "openai" ? "OpenAI" : analysis.data.analysis.source === "gemini" ? "Gemini" : analysis.data.analysis.source === "ai" ? "AI extraction (legacy)" : "Deterministic extraction"}. Review extracted facts and correct them in your profile. {analysis.data.analysis.facts?.analysis && <>{analysis.data.analysis.source === "deterministic" ? "Attempted model" : "Model"}: {analysis.data.analysis.facts.analysis.model ?? "none"}. {analysis.data.analysis.facts.analysis.cacheHit ? "Cached result. " : ""}Experience: {analysis.data.analysis.facts.analysis.counts.experience}, projects: {analysis.data.analysis.facts.analysis.counts.projects}, education: {analysis.data.analysis.facts.analysis.counts.education}, skills: {analysis.data.analysis.facts.analysis.counts.skills}. {analysis.data.analysis.facts.analysis.fallbackReason && <>Fallback reason: {analysis.data.analysis.facts.analysis.fallbackReason}</>}</>}</p>}{activeResume && <button className="secondary-button" type="button" onClick={() => reanalyze.mutate()} disabled={reanalyze.isPending}>{reanalyze.isPending ? "Reanalyzing..." : "Force reanalysis"}</button>}{reanalyze.error && <p className="form-error" role="alert">{reanalyze.error.message}</p>}{analysis.data?.analysis.facts?.technicalSkills && <ResumeFactsSummary facts={analysis.data.analysis.facts} />}{analysis.error && <p className="form-error" role="alert">Could not load the active resume analysis.</p>}<div className="section-heading"><div><h2>Candidate information</h2></div><Link to="/profile">Edit profile →</Link></div>{profile.isLoading && <p className="muted">Loading profile…</p>}{profile.error && <p className="form-error" role="alert">Could not load profile.</p>}{profile.data?.profile ? <><p>{profile.data.profile.headline || "No headline yet"}</p><p className="muted">{profile.data.profile.location || "Location not set"}</p><div className="skill-list">{profile.data.profile.skills.map((skill) => <span className="status-badge" key={skill}>{skill}</span>)}</div>{!profile.data.profile.skills.length && <p className="muted">No skills extracted yet. Add them in your profile.</p>}</> : !profile.isLoading && <p className="muted">Your profile will appear after resume processing.</p>}</section></main>;
}
