import { z } from "zod";
import { getAdminUser, forbidden } from "@/lib/admin";
import { issueApiKey } from "@/lib/api-key-secret";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";

const scopes = ["catalog:read", "orders:create", "orders:read", "wallet:read", "webhooks:manage"] as const;
const keySchema = z.object({
  userId: z.string().min(1),
  name: z.string().trim().min(2).max(80),
  scopes: z.array(z.enum(scopes)).min(1).max(scopes.length),
  ipAllowlist: z.array(z.string().regex(/^(?:\d{1,3}\.){3}\d{1,3}$/)).max(50).default([]),
});

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  const keys = await prisma.apiKey.findMany({
    select: { id: true, userId: true, name: true, prefix: true, scopes: true, active: true, lastUsedAt: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  return Response.json(keys);
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = keySchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Invalid API key details." }, { status: 422 });
  const account = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
  if (!account || (account.role !== "agent" && account.role !== "b2b")) {
    return Response.json({ error: "API keys may only be issued to agent or B2B accounts." }, { status: 422 });
  }

  const issued = issueApiKey();
  const key = await prisma.$transaction(async (tx) => {
    const created = await tx.apiKey.create({
      data: {
        userId: account.id,
        name: parsed.data.name,
        prefix: issued.prefix,
        secretHash: issued.hash,
        scopes: [...new Set(parsed.data.scopes)],
        ipAllowlist: parsed.data.ipAllowlist,
      },
      select: { id: true, name: true, prefix: true, scopes: true },
    });
    await tx.auditLog.create({
      data: {
        actorId: admin.id,
        action: "api_key.created",
        entityType: "api_key",
        entityId: created.id,
        details: { userId: account.id, prefix: created.prefix, scopes: created.scopes },
      },
    });
    return created;
  });
  return Response.json({ ...key, token: issued.token }, { status: 201 });
}
