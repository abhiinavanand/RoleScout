import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";
import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";

const require = createRequire(import.meta.url);
const deadline = setTimeout(() => {
  console.error("Runtime smoke checks timed out.");
  process.exit(1);
}, 45_000);
assert.throws(() => require.resolve("prisma/package.json"), { code: "MODULE_NOT_FOUND" });
assert.equal(typeof PDFParse, "function");
assert.equal(typeof mammoth.extractRawText, "function");

const prisma = new PrismaClient();
try {
  await prisma.$queryRaw`SELECT 1`;
  // Import the worker without starting any processors or provider requests.
  await import("../server/dist/workers/worker-runtime.js");
  const { closeQueues, bullRedisConnection, resumeQueue, jobDiscoveryQueue } = await import("../server/dist/queues/queue-config.js");
  await Promise.all([resumeQueue.waitUntilReady(), jobDiscoveryQueue.waitUntilReady()]);
  await closeQueues();
  await bullRedisConnection.quit();
  console.info("Runtime smoke checks passed.");
} finally {
  clearTimeout(deadline);
  await prisma.$disconnect();
}
