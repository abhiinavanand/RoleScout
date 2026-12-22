import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DiscoverResultsStatus } from "./discover-results-status";
import { SearchForm } from "./search-form";
import type { ProviderCapability } from "../api/jobs";

describe("Discover presentation", () => {
  it("shows a simple result count and progressive message without provider diagnostics", () => {
    const markup = renderToStaticMarkup(<DiscoverResultsStatus searching showResults count={8} partialFailure={false} />);
    expect(markup).toContain("8 jobs found");
    expect(markup).toContain("Finding more opportunities...");
    expect(markup).not.toMatch(/SerpAPI|Apify|Depth limited|fetched/);
  });

  it("uses friendly source names in the search form", () => {
    const providers: ProviderCapability[] = [
      { provider: "serpapi-google-jobs", name: "Google Jobs via SerpAPI", configured: true, scope: "search", status: "ready", missingConfiguration: [], geography: "", lastExecution: null },
      { provider: "apify-linkedin", name: "LinkedIn via Apify", configured: true, scope: "search", status: "ready", missingConfiguration: [], geography: "", lastExecution: null },
    ];
    const markup = renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><SearchForm initialValues={{ query: "Backend Developer", location: undefined, remote: false }} availableProviders={providers} isSubmitting={false} onSubmit={() => undefined} /></QueryClientProvider>);
    expect(markup).toContain("Google Jobs");
    expect(markup).toContain("LinkedIn");
    expect(markup).not.toMatch(/SerpAPI|Apify/);
  });
});
