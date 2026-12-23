import { pathToFileURL } from "node:url";

export function releaseOrigin(value) {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:"))
    || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Use an HTTPS origin or a local HTTP origin without credentials or paths.");
  }
  return url.origin;
}

export async function checkRelease(origin, fetcher = fetch) {
  const base = releaseOrigin(origin);
  const checks = [
    { path: "/health", validate: async (response) => (await response.text()).trim() === "ok" },
    { path: "/api/v1/health/ready", validate: async (response) => {
      const body = await response.json();
      return body.success === true && body.data?.status === "healthy"
        && body.data?.database === "ready" && body.data?.redis === "ready";
    } },
  ];
  return Promise.all(checks.map(async ({ path, validate }) => {
    const start = performance.now();
    let status = null;
    let ok = false;
    try {
      const response = await fetcher(base + path, { redirect: "error", signal: AbortSignal.timeout(5000) });
      status = response.status;
      ok = response.ok && await validate(response);
    } catch {
      // Never print URLs, response bodies or transport errors containing secrets.
    }
    return { path, status, ok, durationMs: Math.round(performance.now() - start) };
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (!process.argv[2]) throw new Error("Supply the release origin.");
    const results = await checkRelease(process.argv[2]);
    console.log(JSON.stringify({ checks: results }));
    if (results.some((check) => !check.ok)) process.exitCode = 1;
  } catch {
    console.error("Invalid release origin. Supply an HTTPS origin or local HTTP origin.");
    process.exitCode = 1;
  }
}
