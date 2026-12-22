import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { verifyPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { sessionCookieName, sessionExpiry, signSession } from "@/lib/session";
import { isSameOrigin } from "@/lib/request-security";

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(200),
});

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = loginSchema.safeParse(payload);
  if (!parsed.success) return Response.json({ error: "Email or password is incorrect." }, { status: 401 });
  const clientIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ?? "unknown";
  const accountHash = createHash("sha256").update(parsed.data.email.toLowerCase()).digest("hex").slice(0, 16);
  const rateKey = `login:${createHash("sha256").update(clientIp).digest("hex").slice(0, 24)}:${accountHash}`;
  const [bucket] = await prisma.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "RateLimitBucket" ("key", "count", "windowStart", "updatedAt")
    VALUES (${rateKey}, 1, NOW(), NOW())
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
  if (bucket.count > 8) return Response.json({ error: "Too many sign-in attempts. Try again shortly." }, { status: 429 });
  const user = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
  if (!user?.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return Response.json({ error: "Email or password is incorrect." }, { status: 401 });
  }
  const expiresAt = sessionExpiry();
  const token = signSession(user.id, expiresAt);
  const response = Response.json({ user: { email: user.email, role: user.role } });
  response.headers.append(
    "Set-Cookie",
    `${sessionCookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${expiresAt - Math.floor(Date.now() / 1000)}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
  );
  return response;
}
