import { describe, expect, it } from "vitest";
import { isAllowedRequestOrigin } from "./request-origin.js";

describe("request origin validation", () => {
  const client = "https://rolescout.example";

  it("permits same-origin mutations and safe navigation", () => {
    expect(isAllowedRequestOrigin("POST", client, client)).toBe(true);
    expect(isAllowedRequestOrigin("GET", undefined, client)).toBe(true);
  });

  it("rejects cross-origin, null and missing origins on mutations", () => {
    for (const origin of ["https://evil.example", "https://rolescout.example.evil.example", "null", undefined]) {
      expect(isAllowedRequestOrigin("POST", origin, client)).toBe(false);
      expect(isAllowedRequestOrigin("DELETE", origin, client)).toBe(false);
    }
  });
});
