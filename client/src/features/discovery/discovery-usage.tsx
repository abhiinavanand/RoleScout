import type { DiscoveryUsage as DiscoveryUsageData } from "../../api/settings";

export function DiscoveryUsage({ usage }: { usage: DiscoveryUsageData }) {
  return <div className="settings-row"><div><strong>Daily discovery allowance</strong>
    <small>{usage.requests} of {usage.requestLimit} provider requests used · UTC</small>
    <small>Estimated spend reserved ${usage.totalReservedUsd.toFixed(2)} of ${usage.totalLimitUsd.toFixed(2)}. Reservations may differ from actual charges.</small>
    <small>Apify reserved ${usage.apifyReservedUsd.toFixed(2)} of ${usage.apifyLimitUsd.toFixed(2)}.</small>
    {!usage.discoveryEnabled && <small>Discovery is paused by the operator.</small>}
    {usage.globalRequestLimitReached && <small>Global daily request allowance reached.</small>}
    {usage.globalApifyLimitReached && <small>Global Apify allowance cannot cover another run.</small>}
  </div><span>{usage.remainingRequests} requests left</span></div>;
}
