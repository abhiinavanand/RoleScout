export type CanonicalLocation = {
  city: string;
  state: string;
  country: string;
  canonicalName: string;
  kind: "city" | "region" | "country" | "custom" | "worldwide";
  countryCode?: string;
  regionCode?: string | null;
};

export function normalizeLocationAlias(value: string): string {
  return value.trim().replace(/\b(?:bangalore|banglore)\b/gi, "Bengaluru");
}

export function findCanonicalLocation(value: string | null | undefined, kind?: string | null): CanonicalLocation | undefined {
  const canonicalName = normalizeLocationAlias(value ?? "");
  if (!canonicalName) return undefined;
  if (/^worldwide$/i.test(canonicalName)) return { city: "Worldwide", state: "", country: "", canonicalName: "Worldwide", kind: "worldwide" };
  const parts = canonicalName.split(",").map((part) => part.trim());
  const resolvedKind = kind === "city" || kind === "region" || kind === "country" ? kind : "custom";
  return { city: parts[0], state: parts.length > 2 ? parts[1] : "", country: parts.length > 1 ? parts[parts.length - 1] : "", canonicalName, kind: resolvedKind };
}
