import { JobStatus, OrderStatus, Prisma } from "@prisma/client";
import { getFulfillmentProvider } from "@/lib/providers/fulfillment";
import { getPaymentProvider } from "@/lib/providers/payment";
import { enqueueOrderWebhook, sendCustomerWebhook } from "@/lib/customer-webhooks";
import { prisma } from "@/lib/prisma";
import { acquireProviderRequestSlot } from "@/lib/provider-rate-limit";

type ClaimedJob = {
  id: string;
  type: string;
  key: string;
  payload: Prisma.JsonValue;
  attempts: number;
  maxAttempts: number;
};

async function claimJob(): Promise<ClaimedJob | null> {
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const candidate = await tx.job.findFirst({
      where: {
        availableAt: { lte: now },
        OR: [
          { status: JobStatus.pending },
          { status: JobStatus.processing, lockedAt: { lt: new Date(now.getTime() - 5 * 60_000) } },
        ],
      },
      orderBy: { createdAt: "asc" },
    });
    if (!candidate) return null;
    const claimed = await tx.job.updateMany({
      where: {
        id: candidate.id,
        OR: [
          { status: JobStatus.pending },
          { status: JobStatus.processing, lockedAt: candidate.lockedAt },
        ],
      },
      data: { status: JobStatus.processing, lockedAt: now, attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) return null;
    return {
      id: candidate.id,
      type: candidate.type,
      key: candidate.key,
      payload: candidate.payload,
      attempts: candidate.attempts + 1,
      maxAttempts: candidate.maxAttempts,
    };
  });
}

async function dispatchOrder(orderId: string, jobId: string): Promise<boolean> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { product: { include: { network: true } } },
  });
  if (!order) throw new Error("Order no longer exists.");
  if (!["paid", "wallet_reserved", "failed_dispatch", "dispatching"].includes(order.status)) return false;

  const prepared = await prisma.order.updateMany({
    where: { id: order.id, status: order.status },
    data: { status: OrderStatus.dispatching, failureReason: null },
  });
  if (!prepared.count) return false;

  const provider = getFulfillmentProvider();
  const providerLimitKey = order.product.kind === "afa" ? "gigzhub:other" : "gigzhub:order";
  const nextAvailableAt = provider.name === "mock"
    ? null
    : await acquireProviderRequestSlot(providerLimitKey, order.product.kind === "afa" ? 12_100 : 3_100);
  if (nextAvailableAt) {
    await prisma.job.updateMany({
      where: { id: jobId, status: JobStatus.processing },
      data: { status: JobStatus.pending, lockedAt: null, attempts: { decrement: 1 }, availableAt: nextAvailableAt },
    });
    return true;
  }
  const result = await provider.submitOrder({
    orderRef: order.ref,
    idempotencyKey: order.ref,
    productCode: order.product.code,
    providerProductCode: order.product.providerProductCode,
    networkSlug: order.product.network.slug,
    kind: order.product.kind,
    dataAmount: order.product.dataAmount,
    recipientMsisdn: order.recipientMsisdn,
    afaDetails: order.afaDetails,
  });
  const nextStatus = result.status === "delivered"
    ? OrderStatus.delivered
    : result.status === "failed" ? OrderStatus.failed_dispatch : OrderStatus.dispatching;
  await prisma.$transaction(async (tx) => {
    const changed = await tx.order.updateMany({
      where: { id: order.id, status: OrderStatus.dispatching },
      data: {
        providerRef: result.providerRef,
        status: nextStatus,
        ...(nextStatus === OrderStatus.failed_dispatch
          ? { failureReason: "Provider reported a fulfillment failure." }
          : {}),
      },
    });
    if (changed.count && nextStatus !== OrderStatus.dispatching) {
      if (nextStatus === OrderStatus.delivered && order.storeOwnerId && order.resellerCost) {
        await tx.resellerEarning.create({
          data: {
            resellerId: order.storeOwnerId,
            orderId: order.id,
            amount: order.price.sub(order.resellerCost),
          },
        });
      }
      await enqueueOrderWebhook(
        tx,
        order.userId ?? order.storeOwnerId,
        nextStatus === OrderStatus.delivered ? "order.delivered" : "order.failed",
        { ...order, status: nextStatus },
      );
    }
  });
  if (result.status === "pending" && result.pollable !== false) {
    await prisma.job.upsert({
      where: { key: `poll:${order.id}` },
      create: {
        type: "poll_dispatch",
        key: `poll:${order.id}`,
        payload: { orderId: order.id, providerRef: result.providerRef },
        availableAt: new Date(Date.now() + 30_000),
      },
      update: { status: JobStatus.pending, availableAt: new Date(Date.now() + 30_000) },
    });
  }
  return false;
}

async function pollDispatch(payload: Record<string, unknown>): Promise<boolean> {
  const orderId = typeof payload.orderId === "string" ? payload.orderId : "";
  const providerRef = typeof payload.providerRef === "string" ? payload.providerRef : "";
  if (!orderId || !providerRef) throw new Error("Dispatch polling job is malformed.");
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { status: true, userId: true, storeOwnerId: true, resellerCost: true, price: true, ref: true },
  });
  if (!order || order.status !== OrderStatus.dispatching) return false;
  const provider = getFulfillmentProvider();
  const nextAvailableAt = provider.name === "mock"
    ? null
    : await acquireProviderRequestSlot("gigzhub:order-status", 610);
  if (nextAvailableAt) {
    await prisma.job.update({
      where: { key: `poll:${orderId}` },
      data: {
        status: JobStatus.pending,
        lockedAt: null,
        attempts: { decrement: 1 },
        availableAt: nextAvailableAt,
      },
    });
    return true;
  }
  const result = await provider.checkStatus(providerRef);
  if (result.status === "delivered" || result.status === "failed") {
    const nextStatus = result.status === "delivered" ? OrderStatus.delivered : OrderStatus.failed_dispatch;
    await prisma.$transaction(async (tx) => {
      const changed = await tx.order.updateMany({
        where: { id: orderId, status: OrderStatus.dispatching },
        data: {
          status: nextStatus,
          ...(nextStatus === OrderStatus.failed_dispatch
            ? { failureReason: "Provider reported a fulfillment failure." }
            : {}),
        },
      });
      if (changed.count) {
        if (nextStatus === OrderStatus.delivered && order.storeOwnerId && order.resellerCost) {
          await tx.resellerEarning.create({
            data: {
              resellerId: order.storeOwnerId,
              orderId,
              amount: order.price.sub(order.resellerCost),
            },
          });
        }
        await enqueueOrderWebhook(
          tx,
          order.userId ?? order.storeOwnerId,
          nextStatus === OrderStatus.delivered ? "order.delivered" : "order.failed",
          { id: orderId, ref: order.ref, status: nextStatus },
        );
      }
    });
    return false;
  } else {
    await prisma.job.update({
      where: { key: `poll:${orderId}` },
      data: {
        status: JobStatus.pending,
        lockedAt: null,
        attempts: 0,
        availableAt: new Date(Date.now() + 60_000),
      },
    });
    return true;
  }
}

async function deliverWebhook(payload: Record<string, unknown>): Promise<void> {
  const deliveryId = typeof payload.deliveryId === "string" ? payload.deliveryId : "";
  if (!deliveryId) throw new Error("Webhook delivery job is malformed.");
  const delivery = await prisma.webhookDelivery.findUnique({
    where: { id: deliveryId },
    include: { endpoint: true },
  });
  if (!delivery || delivery.deliveredAt) return;
  if (!delivery.endpoint.active) {
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: { lastError: "Webhook endpoint was disabled before delivery." },
    });
    return;
  }
  const body = JSON.stringify(delivery.payload);
  const eventId = delivery.eventKey;
  try {
    const statusCode = await sendCustomerWebhook(
      delivery.endpoint.url,
      delivery.endpoint.secretEncrypted,
      body,
      eventId,
    );
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: { statusCode, attempts: { increment: 1 }, deliveredAt: new Date(), lastError: null },
    });
  } catch {
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: { attempts: { increment: 1 }, lastError: "Webhook delivery attempt failed." },
    });
    throw new Error("Webhook delivery failed.");
  }
}

async function verifyPayment(payload: Record<string, unknown>): Promise<void> {
  const orderId = typeof payload.orderId === "string" ? payload.orderId : "";
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.status !== OrderStatus.pending_payment || !order.paymentReference) return;
  const result = await getPaymentProvider().confirmPayment(order.paymentReference);
  if (result.amount !== order.price.toFixed(2) || result.currency !== order.currency) {
    throw new Error("Payment status confirmation amount or currency did not match.");
  }
  if (result.status === "pending") throw new Error("Payment is still pending provider confirmation.");

  await prisma.$transaction(async (tx) => {
    const next = result.status === "paid" ? OrderStatus.paid : OrderStatus.cancelled;
    const changed = await tx.order.updateMany({
      where: { id: order.id, status: OrderStatus.pending_payment },
      data: { status: next, ...(next === OrderStatus.cancelled ? { failureReason: "Payment failed." } : {}) },
    });
    if (changed.count && next === OrderStatus.paid) {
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
  });
}

async function complete(jobId: string): Promise<void> {
  await prisma.job.update({
    where: { id: jobId },
    data: { status: JobStatus.succeeded, lockedAt: null, lastError: null },
  });
}

async function retry(job: ClaimedJob): Promise<void> {
  const payload = job.payload as Record<string, unknown>;
  const failedOrder = job.type === "dispatch_order" && typeof payload.orderId === "string"
    ? await prisma.order.findUnique({
      where: { id: payload.orderId },
      include: { product: true },
    })
    : null;
  const dead = job.attempts >= job.maxAttempts ||
    (failedOrder?.product.kind === "afa");
  const message = `${job.type} attempt failed; retry scheduled or job moved to dead letter.`;
  await prisma.$transaction(async (tx) => {
    await tx.job.update({
      where: { id: job.id },
      data: {
        status: dead ? JobStatus.dead_letter : JobStatus.pending,
        lockedAt: null,
        lastError: message.slice(0, 300),
        availableAt: new Date(Date.now() + Math.min(60 * 60_000, 1_000 * 2 ** Math.min(job.attempts, 12))),
      },
    });
    if (dead && (job.type === "dispatch_order" || job.type === "poll_dispatch")) {
      if (typeof payload.orderId === "string") {
        const order = await tx.order.findUnique({ where: { id: payload.orderId } });
        const changed = await tx.order.updateMany({
          where: { id: payload.orderId, status: OrderStatus.dispatching },
          data: { status: OrderStatus.failed_dispatch, failureReason: "Provider dispatch requires operations review." },
        });
        if (changed.count && order) {
          await enqueueOrderWebhook(tx, order.userId, "order.failed", {
            id: order.id,
            ref: order.ref,
            status: "failed_dispatch",
          });
        }
      }
    }
    if (dead && job.type === "deliver_webhook") {
      const payload = job.payload as Record<string, unknown>;
      if (typeof payload.deliveryId === "string") {
        await tx.webhookDelivery.updateMany({
          where: { id: payload.deliveryId, deliveredAt: null },
          data: { lastError: "Webhook delivery moved to dead letter after repeated failures." },
        });
      }
    }
  });
}

export async function processOne(): Promise<boolean> {
  const job = await claimJob();
  if (!job) return false;
  try {
    const payload = job.payload as Record<string, unknown>;
    let rescheduled = false;
    if (job.type === "dispatch_order" && typeof payload.orderId === "string") {
      rescheduled = await dispatchOrder(payload.orderId, job.id);
    } else if (job.type === "poll_dispatch") {
      rescheduled = await pollDispatch(payload);
    } else if (job.type === "deliver_webhook") {
      await deliverWebhook(payload);
    } else if (job.type === "verify_payment") {
      await verifyPayment(payload);
    } else {
      throw new Error(`Unknown job type: ${job.type}`);
    }
    if (!rescheduled) await complete(job.id);
  } catch {
    await retry(job);
  }
  return true;
}

async function run(): Promise<void> {
  const interval = Number(process.env.WORKER_POLL_INTERVAL_MS ?? 5_000);
  if (!Number.isFinite(interval) || interval < 250) throw new Error("WORKER_POLL_INTERVAL_MS must be at least 250.");
  process.on("SIGINT", () => { void prisma.$disconnect().then(() => process.exit(0)); });
  process.on("SIGTERM", () => { void prisma.$disconnect().then(() => process.exit(0)); });
  for (;;) {
    const worked = await processOne();
    if (!worked) await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

if (!process.env.VERCEL && process.env.NEXT_PHASE !== "phase-production-build") {
  void run().catch(async (error: unknown) => {
    console.error("Worker stopped:", error);
    await prisma.$disconnect();
    process.exitCode = 1;
  });
}
