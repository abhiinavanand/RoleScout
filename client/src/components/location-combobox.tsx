import { useEffect, useId, useRef, useState, type KeyboardEvent, type FocusEvent } from "react";
import { canonicalLocations, type CanonicalLocation } from "../features/jobs/canonical-locations";

type Props = {
  value: CanonicalLocation | undefined;
  onChange: (location: CanonicalLocation | undefined) => void;
  error?: string;
};

export function LocationCombobox({ value, onChange, error }: Props) {
  const inputId = useId();
  const listId = `${inputId}-options`;
  const containerRef = useRef<HTMLDivElement>(null);
  const [inputValue, setInputValue] = useState(value?.city ?? "");
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const suggestions = canonicalLocations.filter((location) => {
    const query = inputValue.trim().toLowerCase();
    return !query || location.canonicalName.toLowerCase().includes(query);
  });

  useEffect(() => {
    function closeOnOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, []);

  function selectLocation(location: CanonicalLocation) {
    onChange(location);
    setInputValue(location.city);
    setOpen(false);
    setHighlightedIndex(-1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!suggestions.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setHighlightedIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setHighlightedIndex((index) => index <= 0 ? suggestions.length - 1 : index - 1);
    } else if (event.key === "Enter" && open && suggestions[highlightedIndex]) {
      event.preventDefault();
      selectLocation(suggestions[highlightedIndex]);
    }
  }

  useEffect(() => {
    if (open && highlightedIndex >= 0) document.getElementById(`${listId}-${highlightedIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [open, highlightedIndex, listId]);

  function closeOnBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }

  return <div className="combobox" ref={containerRef} onBlur={closeOnBlur}>
    <label htmlFor={inputId}>Location</label>
    <input
      id={inputId}
      role="combobox"
      aria-autocomplete="list"
      aria-controls={open ? listId : undefined}
      aria-required="true"
      aria-describedby={error ? `${inputId}-error` : undefined}
      aria-expanded={open}
      aria-activedescendant={open && suggestions[highlightedIndex] ? `${listId}-${highlightedIndex}` : undefined}
      aria-invalid={Boolean(error)}
      value={inputValue}
      onChange={(event) => {
        setInputValue(event.target.value);
        onChange(undefined);
        setHighlightedIndex(-1);
        setOpen(true);
      }}
      onFocus={() => { setOpen(true); setHighlightedIndex(-1); }}
      onKeyDown={onKeyDown}
      placeholder="Choose a location"
      autoComplete="off"
    />
    {open && <ul className="combobox-options" id={listId} role="listbox">
      {suggestions.length ? suggestions.map((location, index) => <li
        id={`${listId}-${index}`}
        key={location.canonicalName}
        role="option"
        aria-selected={value?.canonicalName === location.canonicalName}
        className={index === highlightedIndex ? "highlighted" : ""}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => selectLocation(location)}
      >{location.city}<span>{location.state}, {location.country}</span></li>) : <li className="combobox-empty">No matching locations</li>}
    </ul>}
    {error && <p className="form-error" id={`${inputId}-error`}>{error}</p>}
  </div>;
}
