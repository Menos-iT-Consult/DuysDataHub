import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPaymentProvider } from "@/lib/providers/payment";
import { prisma } from "@/lib/prisma";
import { readBodyLimited } from "@/lib/http-body";

const moolreEventSchema = z.object({
  event_id: z.string().min(1).max(200).optional(),
  event: z.string().max(100).optional(),
  code: z.string().max(100).optional(),
  status: z.union([z.number(), z.string()]).optional(),
  data: z.object({
    event_id: z.string().min(1).max(200).optional(),
    event: z.string().max(100).optional(),
    externalref: z.string().max(200).optional(),
    txstatus: z.union([z.number(), z.string()]).optional(),
    amount: z.union([z.string(), z.number()]).optional(),
    currency: z.string().optional(),
    accountnumber: z.string().optional(),
    fee: z.union([z.string(), z.number()]).optional(),
    transactionid: z.union([z.string(), z.number()]).nullable().optional(),
    reason: z.string().max(1000).optional(),
    receiver: z.string().optional(),
    payee: z.string().optional(),
    hooks: z.array(z.object({
      code: z.string().optional(),
      data: z.object({
        externalref: z.string().max(200).optional(),
        txstatus: z.union([z.number(), z.string()]).optional(),
        amount: z.union([z.string(), z.number()]).optional(),
        currency: z.string().optional(),
        accountnumber: z.string().optional(),
        fee: z.union([z.string(), z.number()]).optional(),
        transactionid: z.union([z.string(), z.number()]).nullable().optional(),
        reason: z.string().max(1000).optional(),
        receiver: z.string().optional(),
        payee: z.string().optional(),
      }).passthrough(),
    }).passthrough()).optional(),
  }).passthrough(),
}).passthrough();

type MoolreTransaction = {
  externalref?: string;
  txstatus?: number | string;
  amount?: number | string;
  currency?: string;
  accountnumber?: string;
  fee?: number | string;
  transactionid?: number | string | null;
  reason?: string;
  receiver?: string;
  payee?: string;
};

function txStatus(value: number | string | undefined): number | null {
  if (value === undefined) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

async function applyPaymentEvent(
  tx: Prisma.TransactionClient,
  event: MoolreTransaction,
  orderRef: string,
  code: string,
) {
  const order = await tx.order.findFirst({
    where: { OR: [{ paymentReference: orderRef }, { ref: orderRef }] },
    select: { id: true, ref: true, status: true, price: true, currency: true },
  });
  if (!order || order.status !== "pending_payment") return order?.ref;

  const status = txStatus(event.txstatus);
  if (code === "P02" || status === 2) {
    await tx.order.updateMany({
      where: { id: order.id, status: "pending_payment" },
      data: { status: "cancelled", failureReason: event.reason ?? "Payment failed." },
    });
    return order.ref;
  }
  if (code !== "P01" || status !== 1) return order.ref;

  const reportedAmount = event.amount === undefined ? Number.NaN : Number(event.amount);
  const amountMatches = Number.isFinite(reportedAmount) &&
    reportedAmount.toFixed(2) === order.price.toFixed(2) &&
    (event.currency === undefined || event.currency === order.currency);
  const expectedAccount = process.env.MOOLRE_ACCOUNT_NUMBER?.trim();
  const accountMatches = Boolean(event.accountnumber) &&
    (!expectedAccount || event.accountnumber === expectedAccount);
  const confirmationLimit = Number(process.env.MOOLRE_AUTO_CONFIRM_LIMIT ?? "500");
  if (!Number.isFinite(confirmationLimit) || confirmationLimit < 0) {
    throw new Error("MOOLRE_AUTO_CONFIRM_LIMIT must be a non-negative GHS amount.");
  }

  if (!amountMatches || !accountMatches || reportedAmount >= confirmationLimit) {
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
  return order.ref;
}

async function applyPayoutEvent(
  tx: Prisma.TransactionClient,
  event: MoolreTransaction,
  eventName: string,
) {
  if (!event.externalref) return;
  const withdrawal = await tx.resellerWithdrawal.findUnique({
    where: { externalRef: event.externalref },
    select: { id: true, status: true, amount: true, receiver: true },
  });
  if (!withdrawal) return;
  const actualReceiver = event.receiver ?? event.payee;
  const reportedAmount = event.amount === undefined ? Number.NaN : Number(event.amount);
  if (!actualReceiver || actualReceiver !== withdrawal.receiver ||
    !Number.isFinite(reportedAmount) ||
    reportedAmount.toFixed(2) !== withdrawal.amount.toFixed(2)) return;

  const status = eventName === "payout.reversed"
    ? "reversed"
    : eventName === "payout.succeeded" && txStatus(event.txstatus) === 1
      ? "paid"
      : eventName === "payout.failed" && txStatus(event.txstatus) === 2
        ? "failed"
        : null;
  if (!status) return;
  const allowedStatuses: Array<"paid" | "processing"> =
    status === "reversed" ? ["paid"] : ["processing"];
  const updated = await tx.resellerWithdrawal.updateMany({
    where: { id: withdrawal.id, status: { in: allowedStatuses } },
    data: {
      status,
      ...(event.fee === undefined ? {} : { fee: String(event.fee) }),
      ...(event.transactionid == null ? {} : { transactionId: String(event.transactionid) }),
      ...(status === "failed" ? { failureReason: event.reason ?? "Moolre payout failed." } : {}),
    },
  });
  if (updated.count) {
    await tx.auditLog.create({
      data: {
        action: "reseller.withdrawal_payout_event",
        entityType: "reseller_withdrawal",
        entityId: withdrawal.id,
        details: {
          event: eventName,
          externalRef: event.externalref,
          fee: event.fee === undefined ? null : String(event.fee),
          transactionId: event.transactionid == null ? null : String(event.transactionid),
        },
      },
    });
  }
}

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
  const eventId = event.event_id ?? event.data.event_id ?? request.headers.get("x-moolre-event-id") ?? "";
  if (!eventId) return new Response("Event ID is required", { status: 400 });
  const eventName = event.event ?? event.data.event ?? event.code ?? "moolre.event";
  const isPayout = eventName.startsWith("payout.");
  const transactions: MoolreTransaction[] = event.data.hooks?.length
    ? event.data.hooks.map((hook) => ({
      ...hook.data,
      reason: undefined,
    }))
    : [event.data];
  const orderRef = transactions.find((transaction) => transaction.externalref)?.externalref;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.providerEvent.create({
        data: {
          provider: "moolre",
          eventId,
          orderRef,
          eventType: eventName,
          payload: {
            event_id: eventId,
            event: eventName,
            code: event.code ?? null,
            refs: transactions.map((item) => item.externalref ?? null),
            txstatuses: transactions.map((item) => item.txstatus ?? null),
          },
        },
      });

      for (const transaction of transactions) {
        if (isPayout) {
          await applyPayoutEvent(tx, transaction, eventName);
          continue;
        }
        const externalRef = transaction.externalref;
        if (!externalRef) continue;
        await applyPaymentEvent(tx, transaction, externalRef, event.code ?? "");
      }
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      return Response.json({ received: true, duplicate: true });
    }
    throw error;
  }
  return Response.json({ received: true });
}
