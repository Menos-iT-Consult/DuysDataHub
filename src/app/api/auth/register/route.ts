import { z } from "zod";
import { consumeRateLimit, rateLimitKey } from "@/lib/rate-limit";
import { hashPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";
import { sessionCookieName, sessionExpiry, signSession } from "@/lib/session";
import { MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { RESERVED_STORE_SLUGS } from "@/domain/storefront";

const registrationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  username: z.string().trim().toLowerCase().min(3).max(30)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
});

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  if (!(await consumeRateLimit(rateLimitKey(request, "partner-signup"), 5, 60 * 60_000))) {
    return Response.json({ error: "Too many sign-up attempts. Try again later." }, { status: 429 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = registrationSchema.safeParse(payload);
  if (!parsed.success || RESERVED_STORE_SLUGS.has(parsed.data.username)) {
    return Response.json({
      error: `Enter a valid name, username, email, and password with at least ${MIN_PASSWORD_LENGTH} characters.`,
    }, { status: 422 });
  }

  try {
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name: parsed.data.name,
          username: parsed.data.username,
          storeSlug: parsed.data.username,
          storeName: parsed.data.name,
          email: parsed.data.email,
          passwordHash: hashPassword(parsed.data.password),
          role: "agent",
        },
        select: { id: true, email: true, name: true, username: true, role: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: created.id,
          action: "user.self_registered",
          entityType: "user",
          entityId: created.id,
          details: { role: created.role, username: created.username },
        },
      });
      return created;
    });

    const expiresAt = sessionExpiry();
    const token = signSession(user.id, expiresAt);
    const response = Response.json({ user: { email: user.email, username: user.username, role: user.role } }, { status: 201 });
    response.headers.append(
      "Set-Cookie",
      `${sessionCookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${expiresAt - Math.floor(Date.now() / 1000)}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
    );
    return response;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      return Response.json({ error: "That email or username is already in use." }, { status: 409 });
    }
    throw error;
  }
}
