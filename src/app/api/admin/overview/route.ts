import { getAdminUser, forbidden } from "@/lib/admin";
import { getGigzhubBalanceState } from "@/lib/gigzhub-admin";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  const [pendingPayment, dispatchReview, deadLetters, paid, dispatching, delivered, cancelled, totals,
    recentOrders, recentEvents, partnerCount, apiKeyCount, gigzhubBalance] = await Promise.all([
    prisma.order.count({ where: { status: "pending_payment" } }),
    prisma.order.count({ where: { status: "failed_dispatch" } }),
    prisma.job.count({ where: { status: "dead_letter" } }),
    prisma.order.count({ where: { status: "paid" } }),
    prisma.order.count({ where: { status: "dispatching" } }),
    prisma.order.count({ where: { status: "delivered" } }),
    prisma.order.count({ where: { status: "cancelled" } }),
    prisma.order.aggregate({ _sum: { price: true }, _count: { id: true } }),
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
    prisma.user.count({ where: { role: { in: ["agent", "b2b"] } } }),
    prisma.apiKey.count({ where: { active: true } }),
    getGigzhubBalanceState(),
  ]);
  return Response.json({
    counts: { pendingPayment, dispatchReview, deadLetters, paid, dispatching, delivered, cancelled, partners: partnerCount, apiKeys: apiKeyCount },
    revenue: totals._sum.price?.toFixed(2) ?? "0.00",
    orderCount: totals._count.id,
    gigzhubBalance,
    orders: recentOrders.map((order) => ({
      ...order,
      recipientMsisdn: order.recipientMsisdn ? `••••••${order.recipientMsisdn.slice(-4)}` : null,
      price: order.price.toFixed(2),
      createdAt: order.createdAt.toISOString(),
    })),
    providerEvents: recentEvents.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
  });
}
