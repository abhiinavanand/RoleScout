import { describe, expect, it } from "vitest";
import { findCanonicalLocation } from "./canonical-locations";

describe("location restoration", () => {
  it("preserves custom worldwide text and city metadata from search history", () => {
    expect(findCanonicalLocation("Bangalore, Karnataka, India", "city")).toMatchObject({ city: "Bengaluru", country: "India", kind: "city" });
    expect(findCanonicalLocation("Small Town, County, Country")).toMatchObject({ canonicalName: "Small Town, County, Country", kind: "custom" });
    expect(findCanonicalLocation("Worldwide")?.kind).toBe("worldwide");
  });
});
