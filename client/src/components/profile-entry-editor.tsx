type ProfileEntry = Record<string, string | string[]>;

type EntryField = { key: string; label: string; required?: boolean; list?: boolean; multiline?: boolean; options?: string[] };

function textValue(item: ProfileEntry, key: string): string {
  const value = item[key];
  return typeof value === "string" ? value : "";
}

function listValue(item: ProfileEntry, key: string): string {
  const value = item[key];
  return Array.isArray(value) ? value.join(", ") : "";
}

export function ProfileEntryEditor({ title, items, fields, onChange }: {
  title: string;
  items: ProfileEntry[];
  fields: EntryField[];
  onChange: (items: ProfileEntry[]) => void;
}) {
  function update(index: number, key: string, value: string | string[]) {
    onChange(items.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  }
  return <section className="profile-entries" aria-label={title}>
    <div className="section-heading"><h2>{title}</h2><button className="secondary-button" type="button" onClick={() => onChange([...items, { name: "", description: "", technologies: [] }])}>Add {title.toLowerCase().replace(/s$/, "")}</button></div>
    {items.length === 0 && <p className="muted">No {title.toLowerCase()} added.</p>}
    {items.map((item, index) => <div className="profile-entry" key={index}>
      <div className="profile-grid">{fields.map((field) => <label key={field.key}>{field.label}{field.multiline ? <textarea value={field.list ? (Array.isArray(item[field.key]) ? (item[field.key] as string[]).join("\n") : "") : textValue(item, field.key)} onChange={(event) => update(index, field.key, field.list ? event.target.value.split("\n").map((value) => value.trim()).filter(Boolean) : event.target.value)} rows={3} /> : field.options ? <select value={textValue(item, field.key) || field.options[0]} onChange={(event) => update(index, field.key, event.target.value)}>{field.options.map((option) => <option key={option} value={option}>{option}</option>)}</select> : <input required={field.required} value={field.list ? listValue(item, field.key) : textValue(item, field.key)} onChange={(event) => update(index, field.key, field.list ? event.target.value.split(",").map((value) => value.trim()).filter(Boolean) : event.target.value)} />}</label>)}</div>
      <label>Summary<textarea value={typeof item.description === "string" ? item.description : ""} onChange={(event) => update(index, "description", event.target.value)} rows={3} /></label>
      {typeof item.evidence === "string" && item.evidence && <p className="muted"><strong>Source evidence:</strong> {item.evidence}</p>}
      <button className="button-link" type="button" onClick={() => onChange(items.filter((_, itemIndex) => itemIndex !== index))}>Remove {title.toLowerCase().replace(/s$/, "")}</button>
    </div>)}
  </section>;
}
