import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ScheduleSettings } from "./schedule-settings";

describe("discovery settings", () => {
  it("starts disabled and offers the supported intervals", () => {
    const client = new QueryClient();
    client.setQueryData(["discovery-settings"], null);
    client.setQueryData(["profile"], { profile: null });
    const html = renderToStaticMarkup(<QueryClientProvider client={client}><ScheduleSettings /></QueryClientProvider>);
    expect(html).toContain("Enable schedule");
    expect(html).toContain("Every three days");
    expect(html).toContain("Weekly");
    expect(html).toMatch(/disabled=""[^>]*>Run now/);
  });

  it("renders settings for a legacy profile with empty preferences", () => {
    const client = new QueryClient();
    client.setQueryData(["discovery-settings"], null);
    client.setQueryData(["profile"], { profile: { preferences: {} } });
    const html = renderToStaticMarkup(<QueryClientProvider client={client}><ScheduleSettings /></QueryClientProvider>);
    expect(html).toContain("Target roles");
    expect(html).toContain("Save schedule");
  });
});
