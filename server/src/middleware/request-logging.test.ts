import type { Request, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestLoggingMiddleware } from "./request-logging.js";

afterEach(() => vi.restoreAllMocks());

describe("request logging", () => {
  it("does not log OAuth codes or query parameters", () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const request = { method: "GET", path: "/api/v1/auth/google/callback", originalUrl: "/api/v1/auth/google/callback?code=secret&state=secret" } as Request;
    let finish = () => {};
    const response = { locals: { requestId: "test" }, statusCode: 302, on: (_event: string, callback: () => void) => { finish = callback; } } as unknown as Response;
    requestLoggingMiddleware(request, response, () => {});
    finish();
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0][0]).toContain("/api/v1/auth/google/callback");
    expect(log.mock.calls[0][0]).not.toContain("secret");
  });
});
