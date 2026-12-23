import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRelease, releaseOrigin } from "./check-release-health.mjs";

test("accepts HTTPS and local HTTP origins only", () => {
  assert.equal(releaseOrigin("https://example.com"), "https://example.com");
  assert.equal(releaseOrigin("http://127.0.0.1:8080"), "http://127.0.0.1:8080");
  for (const origin of ["http://example.com", "https://user:pass@example.com", "https://example.com/path", "https://example.com/?token=x"]) {
    assert.throws(() => releaseOrigin(origin));
  }
});

test("validates readiness dependencies and handles failed requests", async () => {
  const results = await checkRelease("https://example.com", async (url) => {
    if (url.endsWith("/health")) return new Response("ok");
    return Response.json({ success: true, data: { status: "healthy", database: "ready", redis: "not_ready" } });
  });
  assert.deepEqual(results.map(({ ok }) => ok), [true, false]);
  const failures = await checkRelease("https://example.com", async () => { throw new Error("private"); });
  assert.ok(failures.every(({ ok, status }) => !ok && status === null));
  assert.ok(!JSON.stringify(failures).includes("private"));
});
