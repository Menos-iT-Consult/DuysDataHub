import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { enqueueOrderWebhook } from "@/lib/customer-webhooks";
import { prisma } from "@/lib/prisma";
import { readBodyLimited } from "@/lib/http-body";

const callbackSchema = z.object({
  event_id: z.string().min(1).max(200),
  order_ref: z.string().min(1).max(200),
  provider_ref: z.string().min(1).max(200),
  status: z.enum(["pending", "delivered", "failed"]),
});

export async function POST(request: Request) {
  const rawBody = await readBodyLimited(request, 64 * 1024);
  if (!rawBody) return new Response("Payload too large", { status: 413 });
  const secret = process.env.GIGZHUB_WEBHOOK_SECRET;
  const signature = (request.headers.get("x-gigzhub-signature") ?? "").replace(/^sha256=/i, "").trim();
  if (!secret) return new Response("Webhook is not configured", { status: 503 });
  if (!/^[a-f0-9]{64}$/i.test(signature)) return new Response("Invalid signature", { status: 401 });
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const supplied = Buffer.from(signature, "hex");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  const parsed = callbackSchema.safeParse(payload);
  if (!parsed.success) return new Response("Invalid event", { status: 400 });
  const event = parsed.data;
  const order = await prisma.order.findUnique({
    where: { ref: event.order_ref },
    select: { id: true, ref: true, providerRef: true, status: true, userId: true },
  });

  try {
    await prisma.$transaction(async (tx) => {
      const recorded = await tx.providerEvent.create({
        data: {
          provider: "gigzhub",
          eventId: event.event_id,
          orderRef: event.order_ref,
          eventType: event.status,
          payload: {
            event_id: event.event_id,
            order_ref: event.order_ref,
            provider_ref: event.provider_ref,
            status: event.status,
          },
        },
      });
      if (order && order.status === "dispatching" &&
        (!order.providerRef || order.providerRef === event.provider_ref)) {
        if (event.status === "delivered" || event.status === "failed") {
          const nextStatus = event.status === "delivered" ? "delivered" : "failed_dispatch";
          const changed = await tx.order.updateMany({
            where: { id: order.id, status: "dispatching" },
            data: {
              status: nextStatus,
              providerRef: event.provider_ref,
              ...(event.status === "failed"
                ? { failureReason: "Provider reported a fulfillment failure." }
                : {}),
            },
          });
          if (changed.count) {
            await enqueueOrderWebhook(
              tx,
              order.userId,
              event.status === "delivered" ? "order.delivered" : "order.failed",
              { id: order.id, ref: order.ref, status: nextStatus },
            );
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
