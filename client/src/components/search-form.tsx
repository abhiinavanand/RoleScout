import type { FormEvent } from "react";
import { useState } from "react";
import { LocationCombobox } from "./location-combobox";
import type { CanonicalLocation } from "../features/jobs/canonical-locations";
import { LoadingSpinner } from "./loading-spinner";
import type { ProviderCapability } from "../api/jobs";
import { providerLabel } from "../features/jobs/provider-label";

export const employmentTypes = [
  { value: "FULL_TIME", label: "Full-time" },
  { value: "PART_TIME", label: "Part-time" },
  { value: "CONTRACTOR", label: "Contract" },
  { value: "INTERN", label: "Internship" },
];

export const experienceLevels = [
  { value: "ENTRY_LEVEL", label: "Entry level" },
  { value: "MID_LEVEL", label: "Mid-level" },
  { value: "SENIOR_LEVEL", label: "Senior level" },
];

export type SearchFormValues = {
  query: string;
  location: CanonicalLocation | undefined;
  remote: boolean;
  employmentType?: string;
  experienceLevel?: string;
  providers?: string[];
  targetResults?: number;
};

type Props = {
  initialValues: SearchFormValues;
  isSubmitting: boolean;
  availableProviders?: ProviderCapability[];
  onSubmit: (values: SearchFormValues) => void;
  onChange?: (values: SearchFormValues) => void;
};

export function SearchForm({ initialValues, isSubmitting, availableProviders = [], onSubmit, onChange }: Props) {
  const [values, setValues] = useState(initialValues);
  const updateValues = (next: SearchFormValues) => { setValues(next); onChange?.(next); };
  const [validationError, setValidationError] = useState<string>();
  const unavailableProviders = values.providers?.filter((provider) => !availableProviders.some((available) => available.provider === provider)) ?? [];

  function submit(event: FormEvent) {
    event.preventDefault();
    if (values.query.trim().length < 2) {
      setValidationError("Enter at least 2 characters for the job search.");
      return;
    }
    setValidationError(undefined);
    onSubmit({ ...values, query: values.query.trim() });
  }

  return <form className="job-search-form compact-search-form" onSubmit={submit} noValidate>
    <div className="search-bar"><label>Job title or keywords
      <input value={values.query} onChange={(event) => updateValues({ ...values, query: event.target.value })} placeholder="Backend developer" maxLength={200} required />
    </label>
    <LocationCombobox value={values.location} onChange={(location) => updateValues({ ...values, location })} error={!values.location && validationError?.includes("location") ? validationError : undefined} />
    <button className="primary-button" type="submit" disabled={isSubmitting}>{isSubmitting ? <><LoadingSpinner label="Searching" /> Searching...</> : "Search jobs"}</button></div>
    <details className="search-filters"><summary>More filters</summary><div className="search-filter-grid">
      <label>Target jobs
        <select value={values.targetResults ?? 100} onChange={(event) => updateValues({ ...values, targetResults: Number(event.target.value) })}>
          {[50, 100, 250, 500].map((depth) => <option key={depth} value={depth}>{depth} jobs</option>)}
        </select>
      </label>
      <label>Employment type
        <select value={values.employmentType ?? ""} onChange={(event) => updateValues({ ...values, employmentType: event.target.value || undefined })}>
          <option value="">Any employment type</option>
          {employmentTypes.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label>Experience preference
        <select value={values.experienceLevel ?? ""} onChange={(event) => updateValues({ ...values, experienceLevel: event.target.value || undefined })}>
          <option value="">Any experience level</option>
          {experienceLevels.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
        <span className="muted">Used as a search hint; results are not strictly filtered by experience.</span>
      </label>
    </div>
    <label className="checkbox-label"><input type="checkbox" checked={values.remote} onChange={(event) => updateValues({ ...values, remote: event.target.checked })} /> Remote only</label>
    {availableProviders.length > 1 && <fieldset className="provider-selection"><legend>Job sources</legend><p className="muted">Leave all unchecked to search every configured source.</p>{availableProviders.map((provider) => <label className="checkbox-label" key={provider.provider}><input type="checkbox" checked={values.providers?.includes(provider.provider) ?? false} onChange={(event) => { const selected = new Set(values.providers ?? []); if (event.target.checked) selected.add(provider.provider); else selected.delete(provider.provider); updateValues({ ...values, providers: selected.size ? [...selected] : undefined }); }} /> {providerLabel(provider.provider)}</label>)}</fieldset>}
    {unavailableProviders.length > 0 && <p className="form-error" role="alert">Unavailable sources: {unavailableProviders.map(providerLabel).join(", ")}. <button type="button" className="button-link" onClick={() => updateValues({ ...values, providers: values.providers?.filter((provider) => !unavailableProviders.includes(provider)) })}>Remove unavailable sources</button></p>}</details>
    {validationError && !validationError.includes("location") && <p className="form-error" role="alert">{validationError}</p>}
  </form>;
}
