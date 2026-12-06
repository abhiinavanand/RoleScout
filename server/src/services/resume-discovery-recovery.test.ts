import { describe, expect, it, vi } from "vitest";
import { recoverPendingResumeSearches } from "./resume-discovery-recovery.js";

describe("recoverPendingResumeSearches", () => {
  it("retries pending search queueing without creating another search", async () => {
    const searches = { listPendingResumeSearches: vi.fn().mockResolvedValue([{ id: "search_1" }]) };
    const enqueue = vi.fn().mockRejectedValueOnce(new Error("Redis unavailable")).mockResolvedValueOnce({});
    expect(await recoverPendingResumeSearches(searches, enqueue)).toBe(0);
    expect(await recoverPendingResumeSearches(searches, enqueue)).toBe(1);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue).toHaveBeenNthCalledWith(2, { searchId: "search_1" });
  });
});
