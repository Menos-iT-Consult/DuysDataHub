import { NextRequest } from "next/server";
import { apiError, authenticateApiKey } from "@/lib/api-keys";
import { prisma } from "@/lib/prisma";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ ref: string }> },
) {
  const principal = await authenticateApiKey(request, "orders:read");
  if (principal instanceof Response) return principal;
  const { ref } = await context.params;
  const order = await prisma.order.findFirst({
    where: { ref, OR: [{ userId: principal.userId }, { storeOwnerId: principal.userId }] },
    include: { product: { include: { network: { select: { name: true, slug: true } } } } },
  });
  if (!order) return apiError(404, "order_not_found", "Order not found.");
  return Response.json({
    data: {
      ref: order.ref,
      status: order.status,
      network: order.product.network,
      product: order.product.name,
      recipientMsisdn: order.recipientMsisdn,
      price: order.price.toFixed(2),
      currency: order.currency,
      createdAt: order.createdAt.toISOString(),
    },
  });
}
