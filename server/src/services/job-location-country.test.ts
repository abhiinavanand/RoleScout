import { describe, expect, it } from "vitest";
import { jobLocationCountryCode } from "./job-location-country.js";

describe("job location country", () => {
  it("recognizes explicit country labels without guessing from a city or state", () => {
    expect(jobLocationCountryCode("Bengaluru, India")).toBe("IN");
    expect(jobLocationCountryCode("New York, United States")).toBe("US");
    expect(jobLocationCountryCode("Remote - USA")).toBe("US");
    expect(jobLocationCountryCode("London, United Kingdom")).toBe("GB");
    expect(jobLocationCountryCode("Austin, TX")).toBeNull();
  });
});
