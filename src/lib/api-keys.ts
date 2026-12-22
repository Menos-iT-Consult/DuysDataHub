import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashApiKey } from "@/lib/api-key-secret";

export type ApiPrincipal = {
  keyId: string;
  userId: string;
  role: string;
  scopes: string[];
};

export async function authenticateApiKey(
  request: NextRequest,
  requiredScope: string,
): Promise<ApiPrincipal | Response> {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (dyd_[A-Za-z0-9_-]+)$/)?.[1];
  if (!bearer) return apiError(401, "unauthorized", "A valid bearer API key is required.");

  const prefix = bearer.slice(0, 12);
  const key = await prisma.apiKey.findUnique({
    where: { prefix },
    include: { user: { select: { id: true, role: true } } },
  });
  if (!key || !key.active) return apiError(401, "unauthorized", "A valid bearer API key is required.");

  let hash: Buffer;
  try {
    hash = Buffer.from(hashApiKey(bearer), "hex");
  } catch {
    return apiError(503, "api_auth_unavailable", "API-key authentication is not configured.");
  }
  const stored = Buffer.from(key.secretHash, "hex");
  if (stored.length !== hash.length || !timingSafeEqual(stored, hash)) {
    return apiError(401, "unauthorized", "A valid bearer API key is required.");
  }

  if (!key.scopes.includes(requiredScope)) {
    return apiError(403, "forbidden", "This API key does not have the required permission.");
  }

  if (key.ipAllowlist.length) {
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const clientIp = forwarded ?? request.headers.get("x-real-ip");
    if (!clientIp || !key.ipAllowlist.includes(clientIp)) {
      return apiError(403, "ip_not_allowed", "This IP address is not allowed for the API key.");
    }
  }

  const [bucket] = await prisma.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "RateLimitBucket" ("key", "count", "windowStart", "updatedAt")
    VALUES (${key.id}, 1, NOW(), NOW())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimitBucket"."windowStart" <= NOW() - INTERVAL '1 minute' THEN 1
        ELSE "RateLimitBucket"."count" + 1
      END,
      "windowStart" = CASE
        WHEN "RateLimitBucket"."windowStart" <= NOW() - INTERVAL '1 minute' THEN NOW()
        ELSE "RateLimitBucket"."windowStart"
      END,
      "updatedAt" = NOW()
    RETURNING "count"
  `;
  if (bucket.count > 120) {
    return apiError(429, "rate_limited", "Rate limit exceeded; retry shortly.");
  }

  await prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  return { keyId: key.id, userId: key.user.id, role: key.user.role, scopes: key.scopes };
}

export function apiError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}
