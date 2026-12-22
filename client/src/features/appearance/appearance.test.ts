import { describe, expect, it } from "vitest";
import { parseAppearancePreferences } from "./appearance";

describe("appearance preferences", () => {
  it("restores a saved mode and accent", () => {
    expect(parseAppearancePreferences('{"mode":"amoled","accent":"rose"}')).toEqual({ mode: "amoled", accent: "rose" });
  });

  it("ignores invalid or malformed stored values", () => {
    expect(parseAppearancePreferences('{"mode":"unknown","accent":"teal"}')).toEqual({ mode: "dark", accent: "teal" });
    expect(parseAppearancePreferences("not json")).toEqual({ mode: "dark", accent: "periwinkle" });
  });
});
