import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit, rateLimitKey } from "@/lib/rate-limit";

function normalizedPhone(phone: string): string {
  return phone.startsWith("0") ? `+233${phone.slice(1)}` : phone;
}

export async function GET(request: NextRequest) {
  if (!(await consumeRateLimit(rateLimitKey(request, "order-track"), 60, 60_000))) {
    return Response.json({ error: "Too many tracking requests. Try again shortly." }, { status: 429 });
  }
  const ref = request.nextUrl.searchParams.get("ref")?.trim();
  const phone = request.nextUrl.searchParams.get("phone")?.trim();
  if (!ref && (!phone || !/^(?:\+233|0)\d{9}$/.test(phone))) {
    return Response.json({ error: "Provide an order reference or a valid Ghanaian phone number." }, { status: 400 });
  }
  const where = ref
    ? { ref }
    : { recipientMsisdn: normalizedPhone(phone!) };
  const orders = await prisma.order.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 10,
    select: {
      ref: true,
      status: true,
      price: true,
      currency: true,
      createdAt: true,
      product: { select: { name: true, network: { select: { name: true } } } },
    },
  });
  return Response.json({
    orders: orders.map((order) => ({
      ...order,
      price: order.price.toFixed(2),
      createdAt: order.createdAt.toISOString(),
    })),
  });
}
