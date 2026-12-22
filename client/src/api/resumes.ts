import { apiRequest } from "./client";

export type Resume = {
  id: string;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  processingStatus: string;
  processingErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CandidateProfile = {
  headline: string | null;
  summary: string | null;
  location: string | null;
  email: string | null;
  phone: string | null;
  yearsOfExperience: number | null;
  education: Array<Record<string, string | string[]>>;
  skills: string[];
  experience: Array<Record<string, string | string[]>>;
  projects: Array<Record<string, string | string[]>>;
  certifications: Array<Record<string, string | string[]>>;
  links: Array<{ label: string; url: string }>;
  preferences: {
    targetRoles: string[];
    industries: string[];
    locations: string[];
    workModes: Array<"remote" | "hybrid" | "onsite">;
    employmentTypes: Array<"full-time" | "part-time" | "contract" | "internship">;
    minimumSalary: number | null;
    salaryCurrency: string | null;
    experienceLevels: Array<"entry" | "mid" | "senior">;
    willingToRelocate: boolean;
    excludedCompanies: string[];
    excludedKeywords: string[];
  };
};

export const listResumes = () => apiRequest<{ resumes: Resume[]; activeResumeId: string | null }>("/resumes");
export const uploadResume = (file: File) => {
  const formData = new FormData();
  formData.append("resume", file);
  return apiRequest<{ resume: Resume; processingStatus: string; jobId?: string }>("/resumes", { method: "POST", body: formData });
};
export const getResumeStatus = (id: string) => apiRequest<{ id: string; processingStatus: string; processingErrorCode: string | null }>(`/resumes/${id}/status`);
export type ResumeFacts = {
  professionalSummary: string | null;
  technicalSkills: string[];
  softSkills: string[];
  programmingLanguages: string[];
  frameworks: string[];
  tools: string[];
  experience: Array<{ role: string; company: string }>;
  internships: Array<{ role: string; company: string }>;
  education: string[];
  certifications: string[];
  projects: string[];
  industries: string[];
  yearsOfExperience: number | null;
  seniority: "entry" | "mid" | "senior" | null;
  relevantRoles: string[];
  suggestions: string[];
  suggestedRoles?: string[];
  searchKeywords?: string[];
  achievements?: string[];
  experienceLevel?: "entry" | "mid" | "senior" | null;
  analysis?: { provider: string; model: string | null; fallbackReason: string | null; cacheHit: boolean; counts: { experience: number; projects: number; education: number; skills: number } };
};
export const getResumeAnalysis = (id: string) => apiRequest<{ analysis: { resumeId: string; source: "openai" | "gemini" | "ai" | "deterministic"; extractedProfile: CandidateProfile; facts: ResumeFacts; updatedAt: string } }>(`/resumes/${id}/analysis`);
export const deleteResume = (id: string) => apiRequest<{ deleted: boolean }>(`/resumes/${id}`, { method: "DELETE" });
export const getProfile = () => apiRequest<{ profile: CandidateProfile | null }>("/profile");
export const updateProfile = (profile: CandidateProfile) => apiRequest<{ profile: CandidateProfile }>("/profile", { method: "PUT", body: JSON.stringify(profile) });
export const reparseProfile = (force = false) => apiRequest<{ profile: CandidateProfile }>("/profile/reparse", { method: "POST", body: JSON.stringify({ force }) });
export const getProfileSearchPlan = () => apiRequest<{ plan: { query: string; location: string; remote?: boolean; employmentType?: string; experienceLevel?: string } | null; plans: Array<{ query: string; location: string; remote?: boolean }>; suggestedRoles?: string[]; plannedLocations: number; providerAvailable: boolean }>("/profile/search-plan");
export const discoverFromProfile = () => apiRequest<{ searchId: string; processingStatus: string }>("/profile/discover", { method: "POST" });
