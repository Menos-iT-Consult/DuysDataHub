import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getAdminUser, forbidden } from "@/lib/admin";
import { MoolreConfigurationError, getPaymentProvider } from "@/lib/providers/payment";
import { isSameOrigin } from "@/lib/request-security";
import { prisma } from "@/lib/prisma";

const minimumSettingKey = "reseller_withdrawal_minimum_ghs";
const actionSchema = z.object({
  withdrawalId: z.string().min(1),
  action: z.enum(["approve", "reject", "check"]),
  reason: z.string().trim().min(8).max(500).optional(),
}).strict();

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return forbidden();

  const [minimum, withdrawals] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: minimumSettingKey } }),
    prisma.resellerWithdrawal.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { reseller: { select: { id: true, name: true, email: true, storeSlug: true } } },
    }),
  ]);
  return Response.json({
    minimum: minimum?.value ?? "1.00",
    withdrawals: withdrawals.map((withdrawal) => ({
      id: withdrawal.id,
      reseller: withdrawal.reseller,
      amount: withdrawal.amount.toFixed(2),
      fee: withdrawal.fee.toFixed(2),
      channel: withdrawal.channel,
      receiver: `••••••${withdrawal.receiver.slice(-4)}`,
      receiverName: withdrawal.receiverName,
      status: withdrawal.status,
      externalRef: withdrawal.externalRef,
      transactionId: withdrawal.transactionId,
      failureReason: withdrawal.failureReason,
      createdAt: withdrawal.createdAt.toISOString(),
    })),
  });
}

export async function PATCH(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Valid withdrawal action is required." }, { status: 422 });

  const provider = getPaymentProvider();
  if (parsed.data.action !== "reject" && provider.name !== "moolre") {
    return Response.json({ error: "Moolre payouts are unavailable when PAYMENT_PROVIDER=mock." }, { status: 503 });
  }

  if (parsed.data.action === "reject") {
    if (!parsed.data.reason) return Response.json({ error: "A rejection reason is required." }, { status: 422 });
    const changed = await prisma.$transaction(async (tx) => {
      const result = await tx.resellerWithdrawal.updateMany({
        where: { id: parsed.data.withdrawalId, status: "requested" },
        data: { status: "rejected", failureReason: parsed.data.reason },
      });
      if (result.count) {
        await tx.auditLog.create({
          data: {
            actorId: admin.id,
            action: "reseller.withdrawal_rejected",
            entityType: "reseller_withdrawal",
            entityId: parsed.data.withdrawalId,
            details: { reason: parsed.data.reason },
          },
        });
      }
      return result.count;
    });
    if (!changed) return Response.json({ error: "This withdrawal is no longer awaiting review." }, { status: 409 });
    return Response.json({ status: "rejected" });
  }

  let withdrawal = await prisma.resellerWithdrawal.findUnique({
    where: { id: parsed.data.withdrawalId },
  });
  if (!withdrawal) return Response.json({ error: "Withdrawal request not found." }, { status: 404 });

  if (parsed.data.action === "approve") {
    const externalRef = `WDR-${randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`;
    const approved = await prisma.$transaction(async (tx) => {
      const changed = await tx.resellerWithdrawal.updateMany({
        where: { id: withdrawal!.id, status: "requested" },
        data: { status: "processing", externalRef, approvedById: admin.id },
      });
      if (!changed.count) return false;
      await tx.auditLog.create({
        data: {
          actorId: admin.id,
          action: "reseller.withdrawal_approved",
          entityType: "reseller_withdrawal",
          entityId: withdrawal!.id,
          details: { externalRef, amount: withdrawal!.amount.toFixed(2) },
        },
      });
      return true;
    });
    if (!approved) return Response.json({ error: "This withdrawal is no longer awaiting review." }, { status: 409 });
    withdrawal = { ...withdrawal, status: "processing", externalRef, approvedById: admin.id };
  } else if (withdrawal.status !== "processing" || !withdrawal.externalRef) {
    return Response.json({
      status: withdrawal.status,
      message: `Withdrawal is already ${withdrawal.status}.`,
    });
  }

  try {
    const result = parsed.data.action === "approve"
      ? await provider.createPayout({
        amount: withdrawal.amount.toFixed(2),
        receiver: withdrawal.receiver,
        channel: withdrawal.channel as "MTN" | "TELECEL" | "AT",
        externalRef: withdrawal.externalRef!,
      })
      : await provider.confirmPayout(withdrawal.externalRef!, {
        amount: withdrawal.amount.toFixed(2),
        receiver: withdrawal.receiver,
      });

    const nextStatus = result.status === "paid" ? "paid" : result.status === "failed" ? "failed" : "processing";
    await prisma.$transaction(async (tx) => {
      const changed = await tx.resellerWithdrawal.updateMany({
        where: { id: withdrawal!.id, status: "processing" },
        data: {
          status: nextStatus,
          fee: new Prisma.Decimal(result.fee),
          transactionId: result.transactionId,
          ...(nextStatus === "failed" ? { failureReason: result.message } : { failureReason: null }),
        },
      });
      if (changed.count) {
        await tx.auditLog.create({
          data: {
            actorId: admin.id,
            action: nextStatus === "processing" ? "reseller.withdrawal_status_checked" : `reseller.withdrawal_${nextStatus}`,
            entityType: "reseller_withdrawal",
            entityId: withdrawal!.id,
            details: { externalRef: withdrawal!.externalRef, code: result.code, fee: result.fee },
          },
        });
      }
    });
    return Response.json({ status: nextStatus, code: result.code, message: result.message });
  } catch (error) {
    if (error instanceof MoolreConfigurationError && parsed.data.action === "approve") {
      await prisma.resellerWithdrawal.updateMany({
        where: { id: withdrawal.id, status: "processing", externalRef: withdrawal.externalRef },
        data: { status: "requested", externalRef: null, approvedById: null },
      });
      return Response.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof Error) {
      return Response.json({
        status: "processing",
        message: "The payout outcome is not yet confirmed. Check its status before taking any further action.",
      }, { status: 202 });
    }
    throw error;
  }
}

export async function PUT(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = z.object({
    minimum: z.string().regex(/^(?:0|[1-9]\d{0,5})(?:\.\d{1,2})?$/)
      .refine((value) => Number(value) > 0),
  }).strict().safeParse(body);
  if (!parsed.success) return Response.json({ error: "Minimum must be a positive GHS amount." }, { status: 422 });

  await prisma.$transaction([
    prisma.platformSetting.upsert({
      where: { key: minimumSettingKey },
      create: { key: minimumSettingKey, value: new Prisma.Decimal(parsed.data.minimum).toFixed(2) },
      update: { value: new Prisma.Decimal(parsed.data.minimum).toFixed(2) },
    }),
    prisma.auditLog.create({
      data: {
        actorId: admin.id,
        action: "platform.withdrawal_minimum_updated",
        entityType: "platform_setting",
        entityId: minimumSettingKey,
        details: { minimum: new Prisma.Decimal(parsed.data.minimum).toFixed(2) },
      },
    }),
  ]);
  return Response.json({ minimum: new Prisma.Decimal(parsed.data.minimum).toFixed(2) });
}
