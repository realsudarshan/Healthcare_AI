import { createClient } from "redis";

import { isProductionEnvironment } from "@/lib/constants";
import { ChatbotError } from "@/lib/errors";

const MAX_MESSAGES = 10;
const TTL_SECONDS = 60 * 60;

let client: ReturnType<typeof createClient> | null = null;

function getClient() {
  if (!client && process.env.REDIS_URL) {
    client = createClient({ url: process.env.REDIS_URL });
    client.on("error", () => undefined);
    client.connect().catch(() => {
      client = null;
    });
  }
  return client;
}

export async function checkIpRateLimit(ip: string | undefined) {
  if (!isProductionEnvironment || !ip) {
    return;
  }

  const redis = getClient();
  if (!redis?.isReady) {
    return;
  }

  try {
    const key = `ip-rate-limit:${ip}`;
    const [count] = await redis
      .multi()
      .incr(key)
      .expire(key, TTL_SECONDS, "NX")
      .exec();

    if (typeof count === "number" && count > MAX_MESSAGES) {
      throw new ChatbotError("rate_limit:chat");
    }
  } catch (error) {
    if (error instanceof ChatbotError) {
      throw error;
    }
  }
}

const localCounts = new Map<string, { count: number; resetAt: number }>();

/**
 * Counts one use of a per-user hourly allowance; false means it is used up.
 * Falls back to this process's memory when Redis is unavailable, so paid
 * features are never left without a limit.
 */
export async function consumeUserLimit(
  name: string,
  userId: string,
  max: number
): Promise<boolean> {
  const key = `user-limit:${name}:${userId}`;
  const redis = getClient();

  if (redis?.isReady) {
    try {
      const [count] = await redis
        .multi()
        .incr(key)
        .expire(key, TTL_SECONDS, "NX")
        .exec();
      return Number(count) <= max;
    } catch {
      // Fall through to the in-memory count.
    }
  }

  const now = Date.now();
  const current = localCounts.get(key);

  if (!current || current.resetAt <= now) {
    localCounts.set(key, { count: 1, resetAt: now + TTL_SECONDS * 1000 });
    return true;
  }

  current.count += 1;
  return current.count <= max;
}
