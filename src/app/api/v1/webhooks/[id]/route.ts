import { NextRequest } from "next/server";
import { apiError, authenticateApiKey } from "@/lib/api-keys";
import { prisma } from "@/lib/prisma";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const principal = await authenticateApiKey(request, "webhooks:manage");
  if (principal instanceof Response) return principal;
  const { id } = await context.params;
  const removed = await prisma.outboundWebhook.updateMany({
    where: { id, userId: principal.userId },
    data: { active: false },
  });
  if (!removed.count) return apiError(404, "webhook_not_found", "Webhook endpoint not found.");
  return Response.json({ data: { disabled: true } });
}
