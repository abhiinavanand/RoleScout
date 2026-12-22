import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { beginDiscoverSubmission, cancelDiscoverSubmission, clearDiscoverDraft, clearDiscoverSearch, rememberDiscoverDraft, rememberDiscoverSearch, rememberSubmittedSearch, savedDiscoverDraft, savedDiscoverSearch } from "./discover-session";

describe("account-scoped Discover restoration", () => {
  const values = new Map<string, string>();

  beforeEach(() => {
    values.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
    vi.stubGlobal("window", { dispatchEvent: vi.fn() });
    vi.stubGlobal("CustomEvent", class { constructor(public type: string, public options: unknown) {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("restores search filters, page, source and selection only for the same account", () => {
    const params = "searchId=search-1&page=3&source=linkedin&jobId=job-8&query=Engineer";
    rememberDiscoverSearch("account-a", params);
    expect(savedDiscoverSearch("account-a")).toBe(params);
    expect(savedDiscoverSearch("account-b")).toBeNull();
    clearDiscoverSearch("account-a");
    expect(savedDiscoverSearch("account-a")).toBeNull();
  });

  it("retains an accepted POST after navigation but rejects older submissions", () => {
    const oldToken = beginDiscoverSubmission("account-a");
    const newToken = beginDiscoverSubmission("account-a");
    expect(rememberSubmittedSearch("account-a", oldToken, "query=Old", "old-id")).toBe(false);
    expect(rememberSubmittedSearch("account-a", newToken, "query=New&page=1", "new-id")).toBe(true);
    expect(new URLSearchParams(savedDiscoverSearch("account-a") ?? "").get("searchId")).toBe("new-id");
    const discarded = beginDiscoverSubmission("account-a");
    cancelDiscoverSubmission("account-a");
    expect(rememberSubmittedSearch("account-a", discarded, "query=Stale", "stale-id")).toBe(false);
  });

  it("reuses a request key after a lost response for the same criteria", () => {
    const first = beginDiscoverSubmission("account-a", "query=Backend&page=1");
    expect(beginDiscoverSubmission("account-a", "query=Backend&page=1")).toBe(first);
    expect(beginDiscoverSubmission("account-a", "query=DevOps&page=1")).not.toBe(first);
  });

  it("restores unsent criteria only within their account and search context", () => {
    const values = { query: "DevOps Engineer", location: undefined, remote: true, targetResults: 50 };
    rememberDiscoverDraft("account-a", "search-1", values);
    expect(savedDiscoverDraft("account-a", "search-1")).toEqual(values);
    expect(savedDiscoverDraft("account-a", "search-2")).toBeNull();
    expect(savedDiscoverDraft("account-b", "search-1")).toBeNull();
    clearDiscoverDraft("account-a");
    expect(savedDiscoverDraft("account-a", "search-1")).toBeNull();
  });
});
