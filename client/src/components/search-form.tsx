import { useId, useState, type FormEvent } from "react";
import { LocationCombobox } from "./location-combobox";
import { LoadingSpinner } from "./loading-spinner";
import { employmentTypes, experienceLevels, type SearchFormValues } from "../features/jobs/search-params";

type Props = {
  initialValues: SearchFormValues;
  isSubmitting: boolean;
  onSubmit: (values: SearchFormValues) => void;
};

export function SearchForm({ initialValues, isSubmitting, onSubmit }: Props) {
  const [values, setValues] = useState(initialValues);
  const [submitted, setSubmitted] = useState(false);
  const queryErrorId = useId();
  const queryError = submitted && !values.query.trim() ? "Enter a job title or keyword." : undefined;
  const locationError = submitted && !values.location ? "Choose a location from the suggestions." : undefined;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    const query = values.query.trim();
    if (!query || !values.location) {
      event.currentTarget.querySelector<HTMLInputElement>(query ? '[role="combobox"]' : '[name="query"]')?.focus();
      return;
    }
    setSubmitted(false);
    onSubmit({ ...values, query });
  }

  return <form className="job-search-form" onSubmit={submit} noValidate aria-label="Search jobs">
    <label>Job title or keyword
      <input name="query" value={values.query} onChange={(event) => setValues({ ...values, query: event.target.value })}
        placeholder="Backend developer" maxLength={200} required aria-invalid={Boolean(queryError)}
        aria-describedby={queryError ? queryErrorId : undefined} />
      {queryError && <span className="form-error" id={queryErrorId}>{queryError}</span>}
    </label>
    <LocationCombobox value={values.location} onChange={(location) => setValues({ ...values, location })} error={locationError} />
    <label>Employment type
      <select value={values.employmentType ?? ""} onChange={(event) => setValues({ ...values, employmentType: event.target.value || undefined })}>
        <option value="">Any employment type</option>
        {employmentTypes.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
      </select>
    </label>
    <label>Experience level
      <select value={values.experienceLevel ?? ""} onChange={(event) => setValues({ ...values, experienceLevel: event.target.value || undefined })}>
        <option value="">Any experience level</option>
        {experienceLevels.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
      </select>
    </label>
    <div className="search-form-actions">
      <label className="checkbox-label">
        <input type="checkbox" checked={values.remote || values.location?.city === "Remote"} disabled={values.location?.city === "Remote"} onChange={(event) => setValues({ ...values, remote: event.target.checked })} />
        Remote only
      </label>
      <button className="primary-button" type="submit" disabled={isSubmitting}>
        {isSubmitting ? <><LoadingSpinner label="Submitting" /> Starting search…</> : "Search jobs"}
      </button>
    </div>
  </form>;
}
