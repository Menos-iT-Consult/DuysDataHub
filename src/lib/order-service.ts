import { randomUUID } from "node:crypto";
import { OrderStatus, Prisma } from "@prisma/client";
import { priceFor } from "@/domain/pricing";
import { meetsStorePriceFloor } from "@/domain/storefront";
import { prisma } from "@/lib/prisma";

export class OrderValidationError extends Error {}

function normalizeMsisdn(phone: string): string {
  return phone.startsWith("0") ? `+233${phone.slice(1)}` : phone;
}

export async function createGuestOrder(input: {
  productCode: string;
  recipientMsisdn?: string;
  afaDetails?: Record<string, string>;
}) {
  const product = await prisma.product.findFirst({
    where: { code: input.productCode, active: true, network: { active: true } },
    include: { network: true },
  });
  if (!product) throw new OrderValidationError("This product is no longer available.");
  if (product.kind === "data" && !input.recipientMsisdn) {
    throw new OrderValidationError("A recipient phone number is required.");
  }
  if (product.kind === "afa" && (!input.afaDetails || !input.recipientMsisdn)) {
    throw new OrderValidationError("AFA registration details and contact phone number are required.");
  }
  if (product.kind === "afa" && product.network.slug !== "mtn") {
    throw new OrderValidationError("AFA registration is currently supported for MTN numbers only.");
  }
  if (product.kind === "data" && input.afaDetails) {
    throw new OrderValidationError("The submitted details do not match the selected product.");
  }

  const ref = `DDH-${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
  const order = await prisma.order.create({
    data: {
      ref,
      productId: product.id,
      recipientMsisdn: input.recipientMsisdn ? normalizeMsisdn(input.recipientMsisdn) : undefined,
      afaDetails: input.afaDetails as Prisma.InputJsonValue | undefined,
      price: priceFor(product),
      status: OrderStatus.pending_payment,
      paymentMethod: "moolre",
      paymentReference: ref,
      nonRefundableAck: true,
    },
    include: { product: { include: { network: true } } },
  });
  return order;
}

export async function createStorefrontOrder(input: {
  storeSlug: string;
  productCode: string;
  recipientMsisdn?: string;
  afaDetails?: Record<string, string>;
}) {
  const reseller = await prisma.user.findUnique({
    where: { storeSlug: input.storeSlug },
    select: { id: true, storeName: true, storeSlug: true, role: true },
  });
  if (!reseller || (reseller.role !== "agent" && reseller.role !== "b2b")) {
    throw new OrderValidationError("This reseller storefront is unavailable.");
  }
  const product = await prisma.product.findFirst({
    where: { code: input.productCode, active: true, network: { active: true } },
    include: {
      network: true,
      tierPrices: true,
      storePrices: { where: { resellerId: reseller.id } },
    },
  });
  if (!product) throw new OrderValidationError("This product is no longer available.");
  if (product.kind === "data" && (!input.recipientMsisdn || input.afaDetails)) {
    throw new OrderValidationError("The submitted details do not match the selected product.");
  }
  if (product.kind === "afa" && (!input.afaDetails || !input.recipientMsisdn)) {
    throw new OrderValidationError("AFA registration details and contact phone number are required.");
  }
  if (product.kind === "afa" && product.network.slug !== "mtn") {
    throw new OrderValidationError("AFA registration is currently supported for MTN numbers only.");
  }

  const resellerCost = priceFor(product, "agent");
  const configuredPrice = product.storePrices[0]?.price;
  const sellingPrice = Number(configuredPrice ?? resellerCost);
  if (!meetsStorePriceFloor(sellingPrice, product)) {
    throw new OrderValidationError("The reseller's price is below the current minimum. Contact the reseller.");
  }
  const ref = `DDH-${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
  return prisma.order.create({
    data: {
      ref,
      productId: product.id,
      storeOwnerId: reseller.id,
      storefrontSlug: reseller.storeSlug,
      resellerCost: resellerCost.toFixed(2),
      recipientMsisdn: input.recipientMsisdn ? normalizeMsisdn(input.recipientMsisdn) : undefined,
      afaDetails: input.afaDetails as Prisma.InputJsonValue | undefined,
      price: sellingPrice.toFixed(2),
      status: OrderStatus.pending_payment,
      paymentMethod: "moolre",
      paymentReference: ref,
      nonRefundableAck: true,
    },
  });
}

export async function createApiWalletOrder(input: {
  userId: string;
  role: string;
  idempotencyKey: string;
  productCode: string;
  recipientMsisdn: string;
  afaDetails?: Record<string, string>;
}) {
  const existing = await prisma.order.findUnique({
    where: { userId_idempotencyKey: { userId: input.userId, idempotencyKey: input.idempotencyKey } },
  });
  if (existing) return { order: existing, replayed: true };

  const product = await prisma.product.findFirst({
    where: { code: input.productCode, active: true, network: { active: true } },
    include: { tierPrices: true, network: true },
  });
  if (!product) throw new OrderValidationError("This product is not available.");
  if ((product.kind === "data" && (!input.recipientMsisdn || input.afaDetails)) ||
    (product.kind === "afa" && (!input.afaDetails || !input.recipientMsisdn))) {
    throw new OrderValidationError("The submitted details do not match the selected product.");
  }
  if (product.kind === "afa" && product.network.slug !== "mtn") {
    throw new OrderValidationError("AFA registration is currently supported for MTN numbers only.");
  }

  const amount = new Prisma.Decimal(priceFor(product, input.role).toFixed(2));
  const ref = `DDH-${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;

  const order = await prisma.$transaction(async (tx) => {
    const [account] = await tx.$queryRaw<Array<{ id: string; walletBalance: Prisma.Decimal }>>`
      SELECT "id", "walletBalance" FROM "User" WHERE "id" = ${input.userId} FOR UPDATE
    `;
    if (!account || account.walletBalance.lessThan(amount)) {
      throw new Error("Insufficient wallet balance.");
    }
    await tx.user.update({
      where: { id: input.userId },
      data: { walletBalance: { decrement: amount } },
    });

    const created = await tx.order.create({
      data: {
        ref,
        userId: input.userId,
        productId: product.id,
        recipientMsisdn: normalizeMsisdn(input.recipientMsisdn),
        afaDetails: input.afaDetails as Prisma.InputJsonValue | undefined,
        price: amount,
        status: OrderStatus.wallet_reserved,
        paymentMethod: "wallet",
        idempotencyKey: input.idempotencyKey,
        nonRefundableAck: true,
      },
    });
    await tx.walletLedgerEntry.create({
      data: {
        userId: input.userId,
        amount: amount.negated(),
        kind: "order_debit",
        reference: `order:${created.ref}`,
        description: `Wallet payment for order ${created.ref}`,
      },
    });
    await tx.job.create({
      data: {
        type: "dispatch_order",
        key: `dispatch:${created.id}`,
        payload: { orderId: created.id },
      },
    });
    return created;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  return { order, replayed: false };
}
