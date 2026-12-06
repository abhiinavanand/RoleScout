const displayNames = new Intl.DisplayNames(["en"], { type: "region" });
const countries = new Map<string, string>();
for (let first = 65; first <= 90; first += 1) {
  for (let second = 65; second <= 90; second += 1) {
    const code = String.fromCharCode(first, second);
    const name = displayNames.of(code);
    if (name && name !== code) countries.set(name.toLowerCase(), code);
  }
}
countries.set("usa", "US");
countries.set("united states of america", "US");
countries.set("u.s.a.", "US");
countries.set("us", "US");
countries.set("uk", "GB");
countries.set("united kingdom", "GB");

export function jobLocationCountryCode(location: string | undefined): string | null {
  if (!location) return null;
  const lastPart = location.split(",").at(-1)?.trim().toLowerCase().replace(/^remote\s*[-–]\s*/, "").replace(/[()]/g, "");
  return lastPart ? countries.get(lastPart) ?? null : null;
}
