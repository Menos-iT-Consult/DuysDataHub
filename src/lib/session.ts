import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";

export const sessionCookieName = "duys_session";
const sessionDurationSeconds = 8 * 60 * 60;

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters.");
  return secret;
}

export function signSession(userId: string, expiresAt: number): string {
  const payload = `${userId}.${expiresAt}`;
  const signature = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  return `${Buffer.from(payload).toString("base64url")}.${signature}`;
}

export function verifySession(token: string): { userId: string; expiresAt: number } | null {
  const [encodedPayload, signature] = token.split(".");
  if (!encodedPayload || !signature) return null;
  const payload = Buffer.from(encodedPayload, "base64url").toString("utf8");
  const separator = payload.lastIndexOf(".");
  if (separator <= 0) return null;
  const userId = payload.slice(0, separator);
  const expiresAt = Number(payload.slice(separator + 1));
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) return null;
  let expected: Buffer;
  try {
    expected = Buffer.from(createHmac("sha256", sessionSecret()).update(payload).digest("base64url"));
  } catch {
    return null;
  }
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  return { userId, expiresAt };
}

export async function getSessionUser() {
  const jar = await cookies();
  const token = jar.get(sessionCookieName)?.value;
  if (!token) return null;
  const session = verifySession(token);
  if (!session) return null;
  return prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, name: true, role: true, walletBalance: true },
  });
}

export function sessionExpiry(): number {
  return Math.floor(Date.now() / 1000) + sessionDurationSeconds;
}
