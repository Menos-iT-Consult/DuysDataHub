import { getAdminUser, forbidden } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  const { id } = await context.params;
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.apiKey.updateMany({
      where: { id, active: true },
      data: { active: false },
    });
    if (updated.count) {
      await tx.auditLog.create({
        data: {
          actorId: admin.id,
          action: "api_key.revoked",
          entityType: "api_key",
          entityId: id,
        },
      });
    }
    return updated.count;
  });
  if (!result) return Response.json({ error: "Active API key not found." }, { status: 404 });
  return Response.json({ revoked: true });
}
