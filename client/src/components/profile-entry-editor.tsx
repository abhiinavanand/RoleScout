type ProfileEntry = Record<string, string | string[]>;

type EntryField = { key: string; label: string; required?: boolean };

function textValue(item: ProfileEntry, key: string): string {
  const value = item[key];
  return typeof value === "string" ? value : "";
}

export function ProfileEntryEditor({ title, items, fields, onChange }: {
  title: string;
  items: ProfileEntry[];
  fields: EntryField[];
  onChange: (items: ProfileEntry[]) => void;
}) {
  function update(index: number, key: string, value: string) {
    onChange(items.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  }
  return <section className="profile-entries" aria-label={title}>
    <div className="section-heading"><h2>{title}</h2><button className="secondary-button" type="button" onClick={() => onChange([...items, { name: "", description: "", technologies: [] }])}>Add {title.toLowerCase().replace(/s$/, "")}</button></div>
    {items.length === 0 && <p className="muted">No {title.toLowerCase()} added.</p>}
    {items.map((item, index) => <div className="profile-entry" key={index}>
      <div className="profile-grid">{fields.map((field) => <label key={field.key}>{field.label}<input required={field.required} value={textValue(item, field.key)} onChange={(event) => update(index, field.key, event.target.value)} /></label>)}</div>
      <label>Details<textarea value={typeof item.description === "string" ? item.description : ""} onChange={(event) => update(index, "description", event.target.value)} rows={3} /></label>
      <button className="button-link" type="button" onClick={() => onChange(items.filter((_, itemIndex) => itemIndex !== index))}>Remove {title.toLowerCase().replace(/s$/, "")}</button>
    </div>)}
  </section>;
}
