import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPaymentProvider, MoolreConfigurationError } from "@/lib/providers/payment";
import { isSameOrigin } from "@/lib/request-security";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

const withdrawalSchema = z.object({
  amount: z.string().regex(/^(?:0|[1-9]\d{0,5})(?:\.\d{1,2})?$/)
    .refine((value) => Number(value) > 0),
  channel: z.enum(["MTN", "TELECEL", "AT"]),
  receiver: z.string().regex(/^0\d{9}$/),
  confirmedRecipientName: z.string().trim().min(2).max(100).optional(),
}).strict();

const minimumSettingKey = "reseller_withdrawal_minimum_ghs";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return Response.json({ error: "Partner access is required." }, { status: 403 });
  }
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = withdrawalSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Enter a valid GHS amount, Ghana mobile number and network." }, { status: 422 });
  }

  const minimumSetting = await prisma.platformSetting.findUnique({ where: { key: minimumSettingKey } });
  const minimum = new Prisma.Decimal(minimumSetting?.value ?? "1.00");
  const amount = new Prisma.Decimal(parsed.data.amount);
  if (amount.lessThan(minimum)) {
    return Response.json({ error: `The minimum withdrawal is GH₵ ${minimum.toFixed(2)}.` }, { status: 422 });
  }

  let recipientName: string;
  try {
    recipientName = await getPaymentProvider().validateRecipient(
      parsed.data.receiver,
      parsed.data.channel,
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not verify the payout account." },
      { status: error instanceof MoolreConfigurationError ? 503 : 502 },
    );
  }

  if (!parsed.data.confirmedRecipientName) {
    return Response.json({ requiresConfirmation: true, recipientName });
  }
  if (parsed.data.confirmedRecipientName.toLocaleUpperCase() !== recipientName.toLocaleUpperCase()) {
    return Response.json({
      error: "The payout account name changed. Review the current name and confirm again.",
      requiresConfirmation: true,
      recipientName,
    }, { status: 409 });
  }

  try {
    const withdrawal = await prisma.$transaction(async (tx) => {
      const [account] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE
      `;
      if (!account) throw new Error("Partner account was not found.");

      const [earned, reserved, paid, fees] = await Promise.all([
        tx.resellerEarning.aggregate({
          where: { resellerId: user.id },
          _sum: { amount: true },
        }),
        tx.resellerWithdrawal.aggregate({
          where: { resellerId: user.id, status: { in: ["requested", "processing"] } },
          _sum: { amount: true },
        }),
        tx.resellerWithdrawal.aggregate({
          where: { resellerId: user.id, status: "paid" },
          _sum: { amount: true },
        }),
        tx.resellerWithdrawal.aggregate({
          where: { resellerId: user.id, status: { in: ["paid", "reversed"] } },
          _sum: { fee: true },
        }),
      ]);
      const available = (earned._sum.amount ?? new Prisma.Decimal(0))
        .minus(reserved._sum.amount ?? new Prisma.Decimal(0))
        .minus(paid._sum.amount ?? new Prisma.Decimal(0))
        .minus(fees._sum.fee ?? new Prisma.Decimal(0));
      if (available.lessThan(amount)) {
        throw new Error("Requested amount exceeds your available earnings.");
      }

      const created = await tx.resellerWithdrawal.create({
        data: {
          resellerId: user.id,
          amount,
          channel: parsed.data.channel,
          receiver: parsed.data.receiver,
          receiverName: recipientName,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "reseller.withdrawal_requested",
          entityType: "reseller_withdrawal",
          entityId: created.id,
          details: { amount: amount.toFixed(2), channel: parsed.data.channel },
        },
      });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return Response.json({
      id: withdrawal.id,
      amount: withdrawal.amount.toFixed(2),
      status: withdrawal.status,
    }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && (
      error.message === "Partner account was not found." ||
      error.message === "Requested amount exceeds your available earnings."
    )) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    throw error;
  }
}
