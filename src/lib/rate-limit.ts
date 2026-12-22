import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";

export async function consumeRateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  const [bucket] = await prisma.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "RateLimitBucket" ("key", "count", "windowStart", "updatedAt")
    VALUES (${key}, 1, NOW(), NOW())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimitBucket"."windowStart" <= NOW() - (${windowMs} * INTERVAL '1 millisecond') THEN 1
        ELSE "RateLimitBucket"."count" + 1
      END,
      "windowStart" = CASE
        WHEN "RateLimitBucket"."windowStart" <= NOW() - (${windowMs} * INTERVAL '1 millisecond') THEN NOW()
        ELSE "RateLimitBucket"."windowStart"
      END,
      "updatedAt" = NOW()
    RETURNING "count"
  `;
  return bucket.count <= limit;
}

export function rateLimitKey(request: Request, scope: string): string {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ?? "unknown";
  const hash = createHash("sha256").update(ip).digest("hex").slice(0, 32);
  return `${scope}:${hash}`;
}
