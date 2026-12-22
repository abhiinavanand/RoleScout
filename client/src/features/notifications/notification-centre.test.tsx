import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { NotificationBell, NotificationsPage } from "./notification-centre";
import { NotificationSettings } from "./notification-settings";

describe("notification centre", () => {
  it("exposes unread count, history and destination links", () => {
    const client = new QueryClient();
    client.setQueryData(["notifications", 1], { items: [{ id: "one", category: "RESUME",
      title: "Resume ready", body: "Review your profile", destination: "/resume#resume-one",
      createdAt: "2026-12-01T00:00:00Z", readAt: null }], unread: 1, total: 1, page: 1, totalPages: 1 });
    const html = renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter>
      <NotificationBell /><NotificationsPage />
    </MemoryRouter></QueryClientProvider>);
    expect(html).toContain('aria-label="Notifications, 1 unread"');
    expect(html).toContain('href="/resume#resume-one"');
    expect(html).toContain("Mark all read");
    expect(html).toContain("Dismiss");
  });

  it("makes digest delivery limitations and preferences clear", () => {
    const client = new QueryClient();
    client.setQueryData(["notification-preferences"], { newJobs: true, minScore: 75, searchUpdates: true,
      applicationReminders: true, resumeUpdates: true, digestFrequency: "weekly" });
    const html = renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter><NotificationSettings /></MemoryRouter></QueryClientProvider>);
    expect(html).toContain("Minimum match score");
    expect(html).toContain("Email delivery is disabled");
    expect(html).toContain("Generate preview");
  });
});
