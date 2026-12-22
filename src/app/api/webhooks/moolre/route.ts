import { z } from "zod";
import { getPaymentProvider } from "@/lib/providers/payment";
import { prisma } from "@/lib/prisma";
import { readBodyLimited } from "@/lib/http-body";

const moolreEventSchema = z.object({
  event_id: z.string().min(1).max(200),
  externalref: z.string().min(1).max(200),
  status: z.enum(["P01", "P02"]),
  amount: z.union([z.string(), z.number()]).optional(),
  currency: z.string().optional(),
});

export async function POST(request: Request) {
  const rawBody = await readBodyLimited(request, 64 * 1024);
  if (!rawBody) return new Response("Payload too large", { status: 413 });
  const signature = request.headers.get("x-moolre-signature") ?? "";
  if (!getPaymentProvider().verifyWebhook(rawBody, signature)) {
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  const parsed = moolreEventSchema.safeParse(payload);
  if (!parsed.success) return new Response("Invalid event", { status: 400 });

  const event = parsed.data;
  const order = await prisma.order.findFirst({
    where: { OR: [{ paymentReference: event.externalref }, { ref: event.externalref }] },
    select: { id: true, ref: true, status: true, price: true, currency: true },
  });

  try {
    await prisma.$transaction(async (tx) => {
      const recorded = await tx.providerEvent.create({
        data: {
          provider: "moolre",
          eventId: event.event_id,
          orderRef: order?.ref,
          eventType: event.status,
          payload: {
            event_id: event.event_id,
            externalref: event.externalref,
            status: event.status,
            amount: event.amount === undefined ? null : String(event.amount),
            currency: event.currency ?? null,
          },
        },
      });

      if (!order || order.status !== "pending_payment") {
        await tx.providerEvent.update({ where: { id: recorded.id }, data: { processedAt: new Date() } });
        return;
      }

      if (event.status === "P02") {
        await tx.order.updateMany({
          where: { id: order.id, status: "pending_payment" },
          data: { status: "cancelled", failureReason: "Payment failed." },
        });
      } else {
        const reportedAmount = event.amount === undefined ? Number.NaN : Number(event.amount);
        const amountMatches = Number.isFinite(reportedAmount) &&
          reportedAmount.toFixed(2) === order.price.toFixed(2) &&
          event.currency === order.currency;
        const confirmationLimit = Number(process.env.MOOLRE_AUTO_CONFIRM_LIMIT ?? "500");
        if (!Number.isFinite(confirmationLimit) || confirmationLimit < 0) {
          throw new Error("MOOLRE_AUTO_CONFIRM_LIMIT must be a non-negative GHS amount.");
        }
        const needsConfirmation = !amountMatches || reportedAmount >= confirmationLimit;
        if (needsConfirmation) {
          await tx.job.upsert({
            where: { key: `verify-payment:${order.id}` },
            create: {
              type: "verify_payment",
              key: `verify-payment:${order.id}`,
              payload: { orderId: order.id },
            },
            update: {},
          });
        } else {
          const transitioned = await tx.order.updateMany({
            where: { id: order.id, status: "pending_payment" },
            data: { status: "paid" },
          });
          if (transitioned.count === 1) {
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
        }
      }
      await tx.providerEvent.update({ where: { id: recorded.id }, data: { processedAt: new Date() } });
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      return Response.json({ received: true, duplicate: true });
    }
    throw error;
  }
  return Response.json({ received: true });
}
