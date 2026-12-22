import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ ref: string }> },
) {
  if (process.env.NODE_ENV === "production" || process.env.PAYMENT_PROVIDER !== "mock") {
    return Response.json({ error: "Sandbox payment simulation is disabled." }, { status: 404 });
  }
  const { ref } = await context.params;
  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { ref } });
    if (!order) return { error: "Order not found.", status: 404 as const };
    if (order.status !== "pending_payment") return { status: order.status };
    await tx.providerEvent.create({
      data: {
        provider: "mock",
        eventId: `sandbox-${order.ref}`,
        orderRef: order.ref,
        eventType: "P01",
        payload: { externalref: order.ref, status: "P01" },
      },
    });
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: "pending_payment" },
      data: { status: "paid" },
    });
    if (updated.count) {
      await tx.job.create({
        data: {
          type: "dispatch_order",
          key: `dispatch:${order.id}`,
          payload: { orderId: order.id },
        },
      });
    }
    return { status: updated.count ? "paid" : "pending_payment" };
  });
  if ("error" in result) return Response.json({ error: result.error }, { status: 404 });
  return Response.json(result);
}
