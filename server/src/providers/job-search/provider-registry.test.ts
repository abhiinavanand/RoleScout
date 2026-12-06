import { describe, expect, it } from "vitest";
import { env } from "../../config/env.js";
import { createJobProviderRegistry } from "./provider-registry.js";

const unconfigured = {
  ...env,
  JOB_SEARCH_API_KEY: undefined,
  ADZUNA_APP_ID: undefined,
  ADZUNA_APP_KEY: undefined,
  APIFY_API_TOKEN: undefined,
  APIFY_LINKEDIN_ACTOR_ID: undefined,
  APIFY_LINKEDIN_INPUT_TEMPLATE: undefined,
  APIFY_LINKEDIN_FIELD_MAP: undefined,
  JOB_COMPANY_BOARDS: "[]",
};

describe("provider registry configuration", () => {
  it("reports missing settings without values and disables unavailable sources", () => {
    const { capabilities } = createJobProviderRegistry(unconfigured);
    expect(capabilities.find((item) => item.provider === "serpapi-google-jobs")).toMatchObject({ configured: false, missingConfiguration: ["JOB_SEARCH_API_KEY"] });
    expect(capabilities.find((item) => item.provider === "adzuna")).toMatchObject({ configured: false, missingConfiguration: ["ADZUNA_APP_ID", "ADZUNA_APP_KEY"] });
  });

  it("enables configured boards while preserving platform status and country restrictions", () => {
    const boards = JSON.stringify([
      { provider: "greenhouse", boardId: "acme", companyName: "Acme" },
      { provider: "lever", boardId: "north", companyName: "North", region: "eu" },
      { provider: "ashby", boardId: "south", companyName: "South" },
    ]);
    const { capabilities } = createJobProviderRegistry({ ...unconfigured, ADZUNA_APP_ID: "id", ADZUNA_APP_KEY: "key", ADZUNA_COUNTRY: "in", JOB_COMPANY_BOARDS: boards });
    expect(capabilities.filter((item) => item.configured).map((item) => item.provider)).toEqual(["adzuna", "greenhouse:acme", "lever:north", "ashby:south"]);
    expect(capabilities.find((item) => item.provider === "adzuna")?.geography).toContain("IN only");
  });

  it("isolates malformed optional provider settings", () => {
    const { capabilities } = createJobProviderRegistry({ ...unconfigured, JOB_SEARCH_API_KEY: "configured", APIFY_API_TOKEN: "token", APIFY_LINKEDIN_ACTOR_ID: "actor", APIFY_LINKEDIN_INPUT_TEMPLATE: "bad-json", APIFY_LINKEDIN_FIELD_MAP: "bad-json", JOB_COMPANY_BOARDS: "bad-json" });
    expect(capabilities.find((item) => item.provider === "serpapi-google-jobs")?.configured).toBe(true);
    expect(capabilities.find((item) => item.provider === "apify-linkedin")?.status).toBe("invalid_configuration");
    expect(capabilities.find((item) => item.provider === "greenhouse")?.status).toBe("invalid_configuration");
  });
});
