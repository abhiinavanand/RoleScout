const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isolatedUrl(name: string, runtimeName: string, protocols: string[], database: boolean): string | undefined {
  const value = process.env[name];
  if (!value) return undefined;
  let url: URL;
  try { url = new URL(value); }
  catch { throw new Error(`${name} must be a valid local test URL.`); }
  if (value !== process.env[runtimeName] || !localHosts.has(url.hostname) || !protocols.includes(url.protocol)
    || (database && !/^\/rolescout_verify_[a-z0-9_]+$/.test(url.pathname))) {
    throw new Error(`${name} must equal ${runtimeName} and point to an isolated local test service.`);
  }
  return value;
}

export const isolatedTestDatabase = () => isolatedUrl("TEST_DATABASE_URL", "DATABASE_URL", ["postgres:", "postgresql:"], true);
export const isolatedTestRedis = () => isolatedUrl("TEST_REDIS_URL", "REDIS_URL", ["redis:"], false);
