import { NextRequest } from "next/server";
import { getPaymentProvider } from "@/lib/providers/payment";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";
import { consumeRateLimit, rateLimitKey } from "@/lib/rate-limit";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ ref: string }> },
) {
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  if (!(await consumeRateLimit(rateLimitKey(request, "payment-status"), 8, 60_000))) {
    return Response.json({ error: "Too many status checks. Try again shortly." }, { status: 429 });
  }
  const { ref } = await context.params;
  const order = await prisma.order.findUnique({ where: { ref } });
  if (!order || order.status !== "pending_payment" || !order.paymentReference) {
    return Response.json({ error: "This order is not awaiting payment." }, { status: 409 });
  }

  const result = await getPaymentProvider().confirmPayment(order.paymentReference);
  if (result.status === "pending") return Response.json({ status: "pending" });
  if (result.amount !== order.price.toFixed(2) || result.currency !== order.currency) {
    return Response.json({ error: "Payment details do not match this order. Operations will review it." }, { status: 409 });
  }

  const status = result.status === "paid" ? "paid" : "cancelled";
  await prisma.$transaction(async (tx) => {
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: "pending_payment" },
      data: {
        status,
        ...(status === "cancelled" ? { failureReason: "Payment failed." } : {}),
      },
    });
    if (updated.count === 1 && status === "paid") {
      await tx.job.upsert({
        where: { key: `dispatch:${order.id}` },
        create: {
          type: "dispatch_order",
          key: `dispatch:${order.id}`,
          payload: { orderId: order.id },
        },
        update: {},
      });
    }
  });
  return Response.json({ status });
}
