import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DiscoveryUsage } from "./discovery-usage";

describe("discovery usage", () => {
  it("explains paused and exhausted allowances without presenting reservations as charges", () => {
    const markup = renderToStaticMarkup(<DiscoveryUsage usage={{
      day: "2099-01-01", discoveryEnabled: false, requests: 4, requestLimit: 5, remainingRequests: 1,
      apifyReservedUsd: 0.25, apifyLimitUsd: 1, remainingApifyUsd: 0.75,
      totalReservedUsd: 0.5, totalLimitUsd: 1, remainingUsd: 0.5,
      globalRequestLimitReached: true, globalApifyLimitReached: true,
    }} />);
    expect(markup).toContain("4 of 5 provider requests");
    expect(markup).toContain("Discovery is paused");
    expect(markup).toContain("Global daily request allowance reached");
    expect(markup).toContain("Reservations may differ from actual charges");
    expect(markup).toContain("1 requests left");
  });
});
