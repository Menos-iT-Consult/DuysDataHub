import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return Response.json({ error: "Partner access is required." }, { status: 403 });
  }
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  const { id } = await context.params;
  const revoked = await prisma.$transaction(async (tx) => {
    const result = await tx.apiKey.updateMany({
      where: { id, userId: user.id, active: true },
      data: { active: false },
    });
    if (!result.count) return false;
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        action: "api_key.revoked",
        entityType: "api_key",
        entityId: id,
      },
    });
    return true;
  });
  if (!revoked) return Response.json({ error: "Active API key not found." }, { status: 404 });
  return Response.json({ revoked: true });
}
