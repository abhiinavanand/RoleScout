export const appearanceModes = ["light", "dark", "amoled"] as const;
export const accentChoices = ["periwinkle", "blue", "teal", "rose", "amber"] as const;

export type AppearanceMode = (typeof appearanceModes)[number];
export type AccentChoice = (typeof accentChoices)[number];
export type AppearancePreferences = { mode: AppearanceMode; accent: AccentChoice };

const storageKey = "rolescout-appearance";
const defaultPreferences: AppearancePreferences = { mode: "dark", accent: "periwinkle" };

export function parseAppearancePreferences(value: string | null): AppearancePreferences {
  if (!value) return defaultPreferences;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return defaultPreferences;
    const values = parsed as Record<string, unknown>;
    return {
      mode: appearanceModes.find((mode) => mode === values.mode) ?? defaultPreferences.mode,
      accent: accentChoices.find((accent) => accent === values.accent) ?? defaultPreferences.accent,
    };
  } catch {
    return defaultPreferences;
  }
}

export function getAppearancePreferences(): AppearancePreferences {
  if (typeof window === "undefined") return defaultPreferences;
  try { return parseAppearancePreferences(window.localStorage.getItem(storageKey)); }
  catch { return defaultPreferences; }
}

export function applyAppearancePreferences(preferences: AppearancePreferences): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = preferences.mode;
  document.documentElement.dataset.accent = preferences.accent;
  document.documentElement.style.colorScheme = preferences.mode === "light" ? "light" : "dark";
  try { window.localStorage.setItem(storageKey, JSON.stringify(preferences)); }
  catch { /* Appearance still works when browser storage is unavailable. */ }
}
