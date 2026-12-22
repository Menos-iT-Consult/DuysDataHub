import { z } from "zod";
import { issueApiKey } from "@/lib/api-key-secret";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";

const scopes = ["catalog:read", "orders:create", "orders:read", "wallet:read", "webhooks:manage"] as const;
const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  scopes: z.array(z.enum(scopes)).min(1).max(scopes.length),
});

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return Response.json({ error: "Partner access is required." }, { status: 403 });
  }
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Provide a name and at least one valid API scope." }, { status: 422 });

  const issued = issueApiKey();
  const key = await prisma.$transaction(async (tx) => {
    const activeCount = await tx.apiKey.count({ where: { userId: user.id, active: true } });
    if (activeCount >= 5) throw new Error("You can have at most five active API keys.");
    const created = await tx.apiKey.create({
      data: {
        userId: user.id,
        name: parsed.data.name,
        prefix: issued.prefix,
        secretHash: issued.hash,
        scopes: [...new Set(parsed.data.scopes)],
        ipAllowlist: [],
      },
      select: { id: true, name: true, prefix: true, scopes: true, createdAt: true },
    });
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        action: "api_key.created",
        entityType: "api_key",
        entityId: created.id,
        details: { prefix: created.prefix, scopes: created.scopes },
      },
    });
    return created;
  }, { isolationLevel: "Serializable" });
  return Response.json({ ...key, token: issued.token }, { status: 201 });
}
