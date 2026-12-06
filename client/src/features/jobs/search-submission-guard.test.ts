import { describe, expect, it } from "vitest";
import { SearchSubmissionGuard } from "./search-submission-guard";

describe("search submission navigation", () => {
  it("rejects an older response after navigation to another search", async () => {
    const guard = new SearchSubmissionGuard();
    const pending = Promise.resolve("old-search-id");
    const submission = guard.start("query=Backend&page=1");
    expect(guard.navigate("/jobs", "?query=Frontend&searchId=new-search-id")).toBe(true);
    await pending;
    expect(submission.signal.aborted).toBe(true);
    expect(guard.complete(submission.id, "/jobs", "?query=Frontend&searchId=new-search-id")).toBe(false);
  });

  it("rejects an old response after overlapping submissions or unmount", () => {
    const guard = new SearchSubmissionGuard();
    const first = guard.start("query=Backend&page=1");
    const second = guard.start("query=Frontend&page=1");
    expect(first.signal.aborted).toBe(true);
    expect(guard.complete(first.id, "/jobs", "?query=Frontend&page=1")).toBe(false);
    guard.cancel();
    expect(second.signal.aborted).toBe(true);
    expect(guard.complete(second.id, "/jobs", "?query=Frontend&page=1")).toBe(false);
  });

  it("accepts only the response for the active criteria", () => {
    const guard = new SearchSubmissionGuard();
    const submission = guard.start("query=Backend&page=1");
    expect(guard.navigate("/jobs", "?query=Backend&page=1")).toBe(false);
    expect(guard.complete(submission.id, "/jobs", "?query=Backend&page=1")).toBe(true);
  });
});
