import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ProfileZeroResultNotice, ZeroResultExplanation } from "./zero-result-explanation";

describe("ZeroResultExplanation", () => {
  it("explains strict location exclusions and offers remote worldwide alternative", () => {
    const html = renderToStaticMarkup(
      <ZeroResultExplanation
        query="DevOps Engineer"
        location="Raipur, India"
        executions={[{ provider: "serpapi-google-jobs", status: "COMPLETED", resultCount: 25, durationMs: 100, attempts: 1, httpRequests: 2, eligibleCount: 0, rejectionCounts: { cityMismatch: 25 } }]}
        onSearchAlternative={vi.fn()}
      />,
    );
    expect(html).toContain("Job sources returned 25 listings, but none matched your exact location (Raipur, India).");
    expect(html).toContain("Search Remote worldwide");
  });

  it("explains empty provider results for combined titles and offers broadened title", () => {
    const html = renderToStaticMarkup(
      <ZeroResultExplanation
        query="Backend &amp; DevOps Intern"
        location="Raipur, India"
        executions={[{ provider: "serpapi-google-jobs", status: "COMPLETED", resultCount: 0, durationMs: 100, attempts: 1, httpRequests: 1, eligibleCount: 0 }]}
        onSearchAlternative={vi.fn()}
      />,
    );
    expect(html).toContain("No open listings were returned");
    expect(html).toContain("Search &quot;Backend&quot;");
  });
});

describe("ProfileZeroResultNotice", () => {
  it("explains zero-result profile searches and offers profile & remote alternatives", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ProfileZeroResultNotice
          searches={[
            { id: "profile-1", query: "DevOps Engineer", location: "Raipur, India", processingStatus: "COMPLETED", resultCount: 0, createdAt: "2026-12-09T00:00:00Z" },
            { id: "profile-2", query: "Backend Developer", location: "Raipur, India", processingStatus: "COMPLETED", resultCount: 8, createdAt: "2026-12-09T00:00:00Z" },
          ]}
        />
      </MemoryRouter>,
    );
    expect(html).toContain("DevOps Engineer");
    expect(html).toContain("Raipur, India");
    expect(html).toContain("Update locations or remote preferences");
    expect(html).toContain("Search DevOps Engineer (Remote)");
  });
});
