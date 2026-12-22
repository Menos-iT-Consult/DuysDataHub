import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return Response.json({ error: "Partner access is required." }, { status: 403 });
  }

  const [orders, ledger, apiKeys, productCount, spend, storeOrderCount, earnings, earningTotal] = await Promise.all([
    prisma.order.findMany({
      where: { OR: [{ userId: user.id }, { storeOwnerId: user.id }] },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { product: { include: { network: true } } },
    }),
    prisma.walletLedgerEntry.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.apiKey.findMany({
      where: { userId: user.id, active: true },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, prefix: true, scopes: true, lastUsedAt: true, createdAt: true },
    }),
    prisma.product.count({ where: { active: true } }),
    prisma.order.aggregate({ where: { userId: user.id }, _sum: { price: true }, _count: { id: true } }),
    prisma.order.count({ where: { storeOwnerId: user.id } }),
    prisma.resellerEarning.findMany({
      where: { resellerId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { order: { select: { ref: true } } },
    }),
    prisma.resellerEarning.aggregate({ where: { resellerId: user.id }, _sum: { amount: true } }),
  ]);

  return Response.json({
    account: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      balance: user.walletBalance.toFixed(2),
    },
    stats: {
      orderCount: spend._count.id + storeOrderCount,
      spend: spend._sum.price?.toFixed(2) ?? "0.00",
      productCount,
      earnings: earningTotal._sum.amount?.toFixed(2) ?? "0.00",
    },
    orders: orders.map((order) => ({
      ref: order.ref,
      status: order.status,
      recipient: order.recipientMsisdn ? `••••••${order.recipientMsisdn.slice(-4)}` : "AFA",
      amount: order.price.toFixed(2),
      network: order.product.network.name,
      product: order.product.name,
      createdAt: order.createdAt.toISOString(),
    })),
    ledger: ledger.map((entry) => ({
      id: entry.id,
      amount: entry.amount.toFixed(2),
      kind: entry.kind,
      reference: entry.reference,
      description: entry.description,
      createdAt: entry.createdAt.toISOString(),
    })),
    apiKeys,
    earnings: earnings.map((earning) => ({
      id: earning.id,
      orderRef: earning.order.ref,
      amount: earning.amount.toFixed(2),
      createdAt: earning.createdAt.toISOString(),
    })),
  });
}
