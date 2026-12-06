import { redisClient } from "../config/redis.js";
import { AppError } from "../utils/errors.js";

export type AiOperation = "resume" | "job" | "application";

function usageKey(operation: AiOperation, kind: string): string {
  return `rolescout:ai:${new Date().toISOString().slice(0, 10)}:${operation}:${kind}`;
}

export async function reserveAiRequest(operation: AiOperation, dailyLimit: number): Promise<void> {
  if (!redisClient.isReady) throw new AppError(503, "AI_BUDGET_UNAVAILABLE", "AI usage tracking is unavailable.");
  const key = usageKey(operation, "requests");
  const count = await redisClient.incr(key);
  await redisClient.expire(key, 172_800);
  if (count > dailyLimit) throw new AppError(429, "AI_BUDGET_EXCEEDED", "The daily AI request budget has been reached.");
}

export async function recordAiTokens(operation: AiOperation, input: number, output: number): Promise<void> {
  if (!redisClient.isReady) return;
  await redisClient.multi()
    .incrBy(usageKey(operation, "inputTokens"), input)
    .incrBy(usageKey(operation, "outputTokens"), output)
    .expire(usageKey(operation, "inputTokens"), 172_800)
    .expire(usageKey(operation, "outputTokens"), 172_800)
    .exec();
}

export async function getAiUsage(operation: AiOperation): Promise<{ requests: number; inputTokens: number; outputTokens: number }> {
  if (!redisClient.isReady) return { requests: 0, inputTokens: 0, outputTokens: 0 };
  const values = await redisClient.mGet([usageKey(operation, "requests"), usageKey(operation, "inputTokens"), usageKey(operation, "outputTokens")]);
  return { requests: Number(values[0] ?? 0), inputTokens: Number(values[1] ?? 0), outputTokens: Number(values[2] ?? 0) };
}
