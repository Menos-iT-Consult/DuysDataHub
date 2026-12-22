import { JobStatus } from "@prisma/client";
import { getAdminUser, forbidden } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";

export async function POST(
  _request: Request,
  context: { params: Promise<{ ref: string }> },
) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(_request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  const { ref } = await context.params;
  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { ref } });
    if (!order || order.status !== "failed_dispatch") return null;
    const job = await tx.job.upsert({
      where: { key: `dispatch:${order.id}` },
      create: {
        type: "dispatch_order",
        key: `dispatch:${order.id}`,
        payload: { orderId: order.id },
      },
      update: {
        status: JobStatus.pending,
        attempts: 0,
        lockedAt: null,
        availableAt: new Date(),
        lastError: null,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: admin.id,
        action: "order.manual_retry",
        entityType: "order",
        entityId: order.id,
        details: { ref, jobId: job.id },
      },
    });
    return job.id;
  });
  if (!result) return Response.json({ error: "Only failed dispatches can be retried." }, { status: 409 });
  return Response.json({ queued: true, ref }, { status: 202 });
}
