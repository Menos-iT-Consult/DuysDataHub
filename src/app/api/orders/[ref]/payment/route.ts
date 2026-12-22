import { NextRequest } from "next/server";
import { z } from "zod";
import { getPaymentProvider, MoolreConfigurationError, type MoolreChannel } from "@/lib/providers/payment";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";
import { consumeRateLimit, rateLimitKey } from "@/lib/rate-limit";

const paymentSchema = z.object({
  otpCode: z.string().trim().min(4).max(12).optional(),
}).strict();

function moolreChannel(slug: string): MoolreChannel | null {
  if (slug === "mtn") return "MTN";
  if (slug === "telecel") return "TELECEL";
  if (slug === "airteltigo") return "AT";
  return null;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ ref: string }> },
) {
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  if (!(await consumeRateLimit(rateLimitKey(request, "guest-payment"), 12, 60_000))) {
    return Response.json({ error: "Too many payment attempts. Try again shortly." }, { status: 429 });
  }
  const { ref } = await context.params;
  let body: unknown = {};
  const rawBody = await request.text();
  if (rawBody) {
    try {
      body = JSON.parse(rawBody);
    } catch {
      return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
  }
  const parsedBody = paymentSchema.safeParse(body);
  if (!parsedBody.success) {
    return Response.json({ error: "Enter the one-time code sent to the recipient phone." }, { status: 422 });
  }
  const order = await prisma.order.findUnique({
    where: { ref },
    include: { product: { include: { network: true } } },
  });
  if (!order || order.status !== "pending_payment") {
    return Response.json({ error: "This order is not awaiting payment." }, { status: 409 });
  }
  const channel = moolreChannel(order.product.network.slug);
  if (!channel || !order.recipientMsisdn) {
    return Response.json({ error: "This order cannot be paid through Moolre." }, { status: 422 });
  }
  const provider = getPaymentProvider();
  try {
    const paymentRequest = {
      orderRef: order.ref,
      amount: order.price.toFixed(2),
      currency: order.currency,
      payerMsisdn: order.recipientMsisdn.replace(/^\+233/, "0"),
      channel,
      ...(order.paymentOtpVerified ? { otpVerified: true } : { otpCode: parsedBody.data.otpCode }),
    };
    let payment = await provider.createPayment(paymentRequest);
    if (payment.otpVerified) {
      await prisma.order.updateMany({
        where: { id: order.id, status: "pending_payment" },
        data: { paymentOtpVerified: true },
      });
      payment = await provider.createPayment({ ...paymentRequest, otpCode: undefined, otpVerified: true });
    }
    if (payment.promptSent) {
      await prisma.job.upsert({
        where: { key: `verify-payment:${order.id}` },
        create: {
          type: "verify_payment",
          key: `verify-payment:${order.id}`,
          payload: { orderId: order.id },
          availableAt: new Date(Date.now() + 30_000),
        },
        update: {},
      });
    }
    return Response.json({ payment });
  } catch (error) {
    if (error instanceof Error) {
      return Response.json(
        { error: error.message },
        { status: error instanceof MoolreConfigurationError ? 503 : 502 },
      );
    }
    throw error;
  }
}
