import { createHash } from "node:crypto";
import { redisClient } from "../config/redis.js";

export const ANALYSIS_VERSION = "3";

export function analysisCacheKey(kind: "resume" | "job", provider: string, model: string, content: string): string {
  const version = kind === "resume" ? "4" : ANALYSIS_VERSION;
  const hash = createHash("sha256").update(`${version}\0${provider}\0${model}\0${content}`).digest("hex");
  return `rolescout:analysis:${kind}:${hash}`;
}

export async function readAnalysisCache(key: string): Promise<unknown | null> {
  if (!redisClient.isReady) return null;
  const cached = await redisClient.get(key);
  return cached ? JSON.parse(cached) as unknown : null;
}

export async function writeAnalysisCache(key: string, value: unknown): Promise<void> {
  if (!redisClient.isReady) return;
  await redisClient.set(key, JSON.stringify(value), { EX: 30 * 24 * 60 * 60 });
}
