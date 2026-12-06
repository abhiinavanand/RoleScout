import type { FormEvent } from "react";
import { useState } from "react";
import { LocationCombobox } from "./location-combobox";
import type { CanonicalLocation } from "../features/jobs/canonical-locations";
import { LoadingSpinner } from "./loading-spinner";
import type { ProviderCapability } from "../api/jobs";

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
};

type Props = {
  initialValues: SearchFormValues;
  isSubmitting: boolean;
  availableProviders?: ProviderCapability[];
  onSubmit: (values: SearchFormValues) => void;
};

export function SearchForm({ initialValues, isSubmitting, availableProviders = [], onSubmit }: Props) {
  const [values, setValues] = useState(initialValues);
  const [validationError, setValidationError] = useState<string>();
  const unavailableProviders = values.providers?.filter((provider) => !availableProviders.some((available) => available.provider === provider)) ?? [];

  function submit(event: FormEvent) {
    event.preventDefault();
    if (values.query.trim().length < 2) {
      setValidationError("Enter at least 2 characters for the job search.");
      return;
    }
    if (!values.location && !values.remote) {
      setValidationError("Choose a location from the suggestions.");
      return;
    }
    setValidationError(undefined);
    onSubmit({ ...values, query: values.query.trim() });
  }

  return <form className="job-search-form compact-search-form" onSubmit={submit} noValidate>
    <label>Search query
      <input value={values.query} onChange={(event) => setValues({ ...values, query: event.target.value })} placeholder="Backend developer" maxLength={200} required />
    </label>
    <LocationCombobox value={values.location} onChange={(location) => setValues({ ...values, location })} error={!values.location && validationError?.includes("location") ? validationError : undefined} />
    <div className="search-filter-grid">
      <label>Employment type
        <select value={values.employmentType ?? ""} onChange={(event) => setValues({ ...values, employmentType: event.target.value || undefined })}>
          <option value="">Any employment type</option>
          {employmentTypes.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label>Experience preference
        <select value={values.experienceLevel ?? ""} onChange={(event) => setValues({ ...values, experienceLevel: event.target.value || undefined })}>
          <option value="">Any experience level</option>
          {experienceLevels.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
        <span className="muted">Used as a search hint; results are not strictly filtered by experience.</span>
      </label>
    </div>
    <label className="checkbox-label"><input type="checkbox" checked={values.remote} onChange={(event) => setValues({ ...values, remote: event.target.checked })} /> Remote only</label>
    {availableProviders.length > 0 && <fieldset className="provider-selection"><legend>Job sources</legend><p className="muted">Leave all unchecked to search every configured source.</p>{availableProviders.map((provider) => <label className="checkbox-label" key={provider.provider}><input type="checkbox" checked={values.providers?.includes(provider.provider) ?? false} onChange={(event) => { const selected = new Set(values.providers ?? []); if (event.target.checked) selected.add(provider.provider); else selected.delete(provider.provider); setValues({ ...values, providers: selected.size ? [...selected] : undefined }); }} /> {provider.provider}</label>)}</fieldset>}
    {unavailableProviders.length > 0 && <p className="form-error" role="alert">Unavailable sources: {unavailableProviders.join(", ")}. <button type="button" className="button-link" onClick={() => setValues({ ...values, providers: values.providers?.filter((provider) => !unavailableProviders.includes(provider)) })}>Remove unavailable sources</button></p>}
    {validationError && !validationError.includes("location") && <p className="form-error" role="alert">{validationError}</p>}
    <button className="primary-button" type="submit" disabled={isSubmitting}>{isSubmitting ? <><LoadingSpinner label="Searching" /> Searching...</> : "Search jobs"}</button>
  </form>;
}
