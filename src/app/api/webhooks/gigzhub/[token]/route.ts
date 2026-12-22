import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { JobStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isDuplicateEvent(error: unknown): boolean {
  return typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002";
}

const webhookSchema = z.object({
  event: z.string().max(80).optional(),
  orderId: z.string().max(120).optional(),
  reference: z.string().max(120).optional(),
  status: z.enum(["pending", "processing", "delivered", "failed", "cancelled", "refunded", "resolved"]),
  timestamp: z.string().max(80).optional(),
  recipient: z.string().max(40).optional(),
  volume: z.number().finite().optional(),
}).refine((value) => Boolean(value.orderId || value.reference));

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const expectedToken = process.env.GIGZHUB_WEBHOOK_TOKEN ?? "";
  const { token } = await context.params;
  const expected = Buffer.from(expectedToken);
  const supplied = Buffer.from(token);
  if (
    !/^[A-Za-z0-9_-]{32,128}$/.test(expectedToken) ||
    expected.length !== supplied.length ||
    !timingSafeEqual(expected, supplied)
  ) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > 8_192) {
    return Response.json({ error: "Webhook payload is too large." }, { status: 413 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Webhook payload must be valid JSON." }, { status: 400 });
  }
  const parsed = webhookSchema.safeParse(payload);
  if (!parsed.success) return Response.json({ error: "Invalid Gigzhub order notification." }, { status: 400 });

  const providerRefs = [parsed.data.reference, parsed.data.orderId].filter((value): value is string => Boolean(value));
  const order = await prisma.order.findFirst({
    where: { providerRef: { in: providerRefs } },
    select: { id: true, ref: true, providerRef: true, status: true },
  });
  if (!order || order.status !== "dispatching" || !order.providerRef) {
    return Response.json({ received: true, queued: false }, { status: 202 });
  }

  const eventId = createHash("sha256").update(rawBody).digest("hex");
  try {
    await prisma.$transaction(async (tx) => {
      await tx.providerEvent.create({
        data: {
          provider: "gigzhub",
          eventId,
          orderRef: order.ref,
          eventType: parsed.data.event ?? "order.status.updated",
          payload: {
            orderId: parsed.data.orderId ?? null,
            reference: parsed.data.reference ?? null,
            status: parsed.data.status,
            timestamp: parsed.data.timestamp ?? null,
          },
        },
      });
      await tx.job.upsert({
        where: { key: `poll:${order.id}` },
        create: {
          type: "poll_dispatch",
          key: `poll:${order.id}`,
          payload: { orderId: order.id, providerRef: order.providerRef },
          availableAt: new Date(),
        },
        update: {
          status: JobStatus.pending,
          lockedAt: null,
          attempts: 0,
          lastError: null,
          availableAt: new Date(),
          payload: { orderId: order.id, providerRef: order.providerRef },
        },
      });
    });
  } catch (error) {
    if (isDuplicateEvent(error)) {
      return Response.json({ received: true, duplicate: true }, { status: 200 });
    }
    throw error;
  }
  return Response.json({ received: true, queued: true }, { status: 202 });
}
