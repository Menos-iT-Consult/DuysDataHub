import { getAdminUser, forbidden } from "@/lib/admin";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  const [pendingPayment, dispatchReview, deadLetters, recentOrders, recentEvents] = await Promise.all([
    prisma.order.count({ where: { status: "pending_payment" } }),
    prisma.order.count({ where: { status: "failed_dispatch" } }),
    prisma.job.count({ where: { status: "dead_letter" } }),
    prisma.order.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        ref: true,
        status: true,
        price: true,
        createdAt: true,
        recipientMsisdn: true,
        product: { select: { name: true, network: { select: { name: true } } } },
      },
    }),
    prisma.providerEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { provider: true, eventId: true, eventType: true, orderRef: true, processedAt: true, createdAt: true },
    }),
  ]);
  return Response.json({
    counts: { pendingPayment, dispatchReview, deadLetters },
    orders: recentOrders.map((order) => ({
      ...order,
      recipientMsisdn: order.recipientMsisdn ? `••••••${order.recipientMsisdn.slice(-4)}` : null,
      price: order.price.toFixed(2),
      createdAt: order.createdAt.toISOString(),
    })),
    providerEvents: recentEvents.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
  });
}
