import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getAdminUser, forbidden } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";

const adjustmentSchema = z.object({
  userId: z.string().min(1),
  amount: z.string().regex(/^-?(?:0|[1-9]\d{0,5})(?:\.\d{1,2})?$/).refine((value) => Number(value) !== 0),
  reference: z.string().trim().min(4).max(100),
  reason: z.string().trim().min(8).max(500),
});

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = adjustmentSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Valid user, amount, reference and reason are required." }, { status: 422 });
  const amount = new Prisma.Decimal(parsed.data.amount);
  const reference = `manual:${parsed.data.reference}`;
  try {
    const entry = await prisma.$transaction(async (tx) => {
      const [account] = await tx.$queryRaw<Array<{ id: string; walletBalance: Prisma.Decimal }>>`
        SELECT "id", "walletBalance" FROM "User" WHERE "id" = ${parsed.data.userId} FOR UPDATE
      `;
      if (!account || (amount.isNegative() && account.walletBalance.lessThan(amount.abs()))) {
        throw new Error("Target account does not exist or has insufficient balance.");
      }
      await tx.user.update({
        where: { id: parsed.data.userId },
        data: { walletBalance: { increment: amount } },
      });
      const ledger = await tx.walletLedgerEntry.create({
        data: {
          userId: parsed.data.userId,
          amount,
          kind: amount.isPositive() ? "manual_credit" : "manual_adjustment",
          reference,
          description: parsed.data.reason,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: admin.id,
          action: "wallet.manual_adjustment",
          entityType: "wallet_ledger_entry",
          entityId: ledger.id,
          details: { userId: parsed.data.userId, amount: amount.toFixed(2), reference },
        },
      });
      return ledger;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return Response.json({ id: entry.id, reference: entry.reference, amount: entry.amount.toFixed(2) }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Target account")) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      return Response.json({ error: "This adjustment reference has already been used." }, { status: 409 });
    }
    throw error;
  }
}
