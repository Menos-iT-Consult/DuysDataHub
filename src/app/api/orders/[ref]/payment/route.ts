import { NextRequest } from "next/server";
import { getPaymentProvider } from "@/lib/providers/payment";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit, rateLimitKey } from "@/lib/rate-limit";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ ref: string }> },
) {
  if (!(await consumeRateLimit(rateLimitKey(request, "guest-payment"), 12, 60_000))) {
    return Response.json({ error: "Too many payment attempts. Try again shortly." }, { status: 429 });
  }
  const { ref } = await context.params;
  const order = await prisma.order.findUnique({
    where: { ref },
    include: { product: true },
  });
  if (!order || order.status !== "pending_payment") {
    return Response.json({ error: "This order is not awaiting payment." }, { status: 409 });
  }
  const provider = getPaymentProvider();
  try {
    const payment = await provider.createPayment({
      orderRef: order.ref,
      amount: order.price.toFixed(2),
      currency: order.currency,
      payerMsisdn: order.recipientMsisdn ?? "",
      returnUrl: `${process.env.APP_URL ?? request.nextUrl.origin}/?order=${encodeURIComponent(order.ref)}`,
    });
    return Response.json({ payment });
  } catch (error) {
    if (error instanceof Error) {
      return Response.json({ error: error.message }, { status: 503 });
    }
    throw error;
  }
}
