import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { type CanonicalLocation, findCanonicalLocation } from "../features/jobs/canonical-locations";
import { searchLocations } from "../api/locations";

type Props = {
  value: CanonicalLocation | undefined;
  onChange: (location: CanonicalLocation | undefined) => void;
  error?: string;
  label?: string;
};

export function LocationCombobox({ value, onChange, error, label = "Location" }: Props) {
  const inputId = useId();
  const listId = `${inputId}-options`;
  const containerRef = useRef<HTMLDivElement>(null);
  const [inputValue, setInputValue] = useState(value?.canonicalName ?? "");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const locations = useQuery({ queryKey: ["locations", debouncedQuery], queryFn: () => searchLocations(debouncedQuery), enabled: open && debouncedQuery.length >= 2, staleTime: 24 * 60 * 60 * 1000 });
  const suggestions = locations.data?.locations ?? [];

  useEffect(() => { setInputValue(value?.canonicalName ?? ""); }, [value?.canonicalName]);
  useEffect(() => { const timer = setTimeout(() => setDebouncedQuery(inputValue.trim()), 300); return () => clearTimeout(timer); }, [inputValue]);
  useEffect(() => {
    function closeOnOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, []);

  function selectLocation(location: CanonicalLocation) {
    onChange(location);
    setInputValue(location.canonicalName);
    setOpen(false);
    setHighlightedIndex(0);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") { setOpen(false); return; }
    if (!open || !suggestions.length) return;
    if (event.key === "ArrowDown") { event.preventDefault(); setHighlightedIndex((index) => (index + 1) % suggestions.length); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setHighlightedIndex((index) => (index - 1 + suggestions.length) % suggestions.length); }
    else if (event.key === "Enter") { event.preventDefault(); selectLocation(toCanonicalLocation(suggestions[highlightedIndex])); }
  }

  return <div className="combobox" ref={containerRef}>
    <label htmlFor={inputId}>{label}</label>
    <input id={inputId} role="combobox" aria-autocomplete="list" aria-controls={listId} aria-expanded={open}
      aria-activedescendant={open && suggestions[highlightedIndex] ? `${listId}-${highlightedIndex}` : undefined}
      aria-invalid={Boolean(error)} value={inputValue}
      onChange={(event) => { const text = event.target.value; setInputValue(text); onChange(findCanonicalLocation(text)); setHighlightedIndex(0); setOpen(true); }}
      onFocus={() => setOpen(true)} onKeyDown={onKeyDown} placeholder="City, region, country or Worldwide" autoComplete="off" />
    {open && debouncedQuery.length >= 2 && <ul className="combobox-options" id={listId} role="listbox">
      {locations.isLoading && <li className="combobox-empty">Finding locations…</li>}
      {locations.error && <li className="combobox-empty">Suggestions unavailable. Your typed location still works.</li>}
      {locations.data && !locations.data.configured && <li className="combobox-empty">Autocomplete is not configured. Your typed location still works.</li>}
      {suggestions.map((location, index) => <li id={`${listId}-${index}`} key={location.id} role="option" aria-selected={value?.canonicalName === location.canonicalName}
        className={index === highlightedIndex ? "highlighted" : ""} onMouseDown={(event) => { event.preventDefault(); selectLocation(toCanonicalLocation(location)); }}>
        {location.name}<span>{location.canonicalName} · {location.kind}</span>
      </li>)}
      {locations.data?.configured && !suggestions.length && <li className="combobox-empty">No suggestions. Use your typed location.</li>}
      {suggestions.length > 0 && <li className="combobox-attribution" role="presentation">Location data © <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a> (CC BY 4.0)</li>}
    </ul>}
    {error && <p className="form-error" id={`${inputId}-error`}>{error}</p>}
  </div>;
}

function toCanonicalLocation(location: Awaited<ReturnType<typeof searchLocations>>["locations"][number]): CanonicalLocation {
  return { city: location.name, state: location.region ?? "", country: location.country, countryCode: location.countryCode, regionCode: location.regionCode, canonicalName: location.canonicalName, kind: location.kind };
}
