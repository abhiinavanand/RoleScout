export function JobDescription({ text }: { text: string }) {
  const sections = text.trim().split(/\n\s*\n/).map((section) => section.trim()).filter(Boolean);
  if (!sections.length) return <p className="muted">No description provided by the source.</p>;
  return <div className="formatted-description">{sections.map((section, index) => <p key={index}>{section}</p>)}</div>;
}
