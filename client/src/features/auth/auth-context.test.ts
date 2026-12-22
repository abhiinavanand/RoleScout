import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { clearAccountQueries } from "./auth-context";

describe("account query cache", () => {
  it("removes private results when the account changes", () => {
    const client = new QueryClient();
    client.setQueryData(["auth", "me"], { user: { id: "next-user" } });
    client.setQueryData(["recommendations", 1], { recommendations: ["previous-user-job"] });
    client.setQueryData(["saved-jobs"], { items: ["previous-user-save"] });

    clearAccountQueries(client);

    expect(client.getQueryData(["auth", "me"])).toBeDefined();
    expect(client.getQueryData(["recommendations", 1])).toBeUndefined();
    expect(client.getQueryData(["saved-jobs"])).toBeUndefined();
  });
});
