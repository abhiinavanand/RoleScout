import { describe, expect, it, vi } from "vitest";
import { recoverPendingSearches } from "./resume-discovery-recovery.js";

describe("recoverPendingSearches", () => {
  it("retries manual and automatic search queueing without creating another search", async () => {
    const searches = { listPendingSearches: vi.fn().mockResolvedValue([{ id: "manual_1" }, { id: "auto_1" }]) };
    const enqueue = vi.fn().mockRejectedValueOnce(new Error("Redis unavailable")).mockResolvedValueOnce({});
    expect(await recoverPendingSearches(searches, enqueue)).toBe(1);
    expect(await recoverPendingSearches(searches, enqueue)).toBe(2);
    expect(enqueue).toHaveBeenCalledTimes(4);
    expect(enqueue).toHaveBeenNthCalledWith(3, { searchId: "manual_1" });
  });
});


vi.mock("./discovery-control.js", () => ({ requireDiscoveryEnabled: async () => undefined, isDiscoveryEnabled: async () => true }));
