import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";

let currentUser: { name: string } | null = null;
vi.mock("../features/auth/auth-context", () => ({ useAuth: () => ({ user: currentUser }) }));

import { PublicLayout } from "./public-layout";
import { LandingPage } from "../pages/landing-page";
import { PublicPolicyPage } from "../pages/public-policy-page";

function renderPublicRoute(path: string) {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><Routes><Route element={<PublicLayout />}>
    <Route path="/" element={<LandingPage />} />
    <Route path="/privacy" element={<PublicPolicyPage kind="privacy" />} />
    <Route path="/terms" element={<PublicPolicyPage kind="terms" />} />
  </Route></Routes></MemoryRouter>);
}

describe("public pages", () => {
  beforeEach(() => { currentUser = null; });

  it("shows guest actions and labels the preview as illustrative", () => {
    const markup = renderPublicRoute("/");
    expect(markup).toContain("Your next role.");
    expect(markup).toContain("href=\"/login\"");
    expect(markup).toContain("href=\"/register\"");
    expect(markup).toContain("Illustrative preview · no live job data");
    expect(markup).not.toContain("Open Dashboard");
  });

  it("offers the dashboard to an authenticated user", () => {
    currentUser = { name: "Candidate" };
    const markup = renderPublicRoute("/");
    expect(markup).toContain("Open Dashboard");
    expect(markup).toContain("href=\"/dashboard\"");
    expect(markup).not.toContain("href=\"/login\"");
  });

  it("renders both policies with a visible draft notice", () => {
    expect(renderPublicRoute("/privacy")).toContain("Privacy policy");
    expect(renderPublicRoute("/terms")).toContain("Terms of use");
    expect(renderPublicRoute("/terms")).toContain("requires legal and product review before production use");
  });
});
