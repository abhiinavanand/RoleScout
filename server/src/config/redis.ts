import { createClient } from "redis";
import { env } from "./env.js";

export const redisClient = createClient({ url: env.REDIS_URL });

redisClient.on("error", () => {
  console.error(JSON.stringify({ event: "redis_error" }));
});

export async function connectRedis(): Promise<void> {
  if (!redisClient.isOpen) {
    await redisClient.connect();
  }
}
