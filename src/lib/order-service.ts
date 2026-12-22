import { createHash, randomUUID } from "node:crypto";
import { OrderStatus, Prisma } from "@prisma/client";
import { priceFor } from "@/domain/pricing";
import { meetsStorePriceFloor } from "@/domain/storefront";
import { getCachedGigzhubOffers, isValidGigzhubProductMapping } from "@/lib/gigzhub-admin";
import { prisma } from "@/lib/prisma";
import { acquireProviderRequestSlot } from "@/lib/provider-rate-limit";
import { getFulfillmentProvider } from "@/lib/providers/fulfillment";

export class OrderValidationError extends Error {}
export class OrderProviderError extends Error {
  constructor(message: string, readonly status = 503) {
    super(message);
  }
}

function normalizeMsisdn(phone: string): string {
  return phone.startsWith("0") ? `+233${phone.slice(1)}` : phone;
}

function canonicalPhone(phone: string): string {
  const normalized = normalizeMsisdn(phone);
  return normalized.startsWith("+") ? normalized.slice(1) : normalized;
}

async function ensureMappedDataProduct(product: {
  kind: string;
  code: string;
  dataAmount: string | null;
  providerProductCode: string | null;
  network: { slug: string };
}, providerName: string): Promise<void> {
  if (product.kind !== "data" || providerName === "mock") return;
  if (!product.providerProductCode) {
    throw new OrderValidationError(`${product.code} is not mapped to an active Gigzhub offer. Please contact support.`);
  }
  const catalog = await getCachedGigzhubOffers();
  if (!isValidGigzhubProductMapping(product.network.slug, product.dataAmount, product.providerProductCode, catalog.offers)) {
    throw new OrderValidationError(`${product.code} is not mapped to a current Gigzhub offer. Please contact support.`);
  }
}

async function requireProviderSlot(key: string, intervalMs: number, limitedMessage: string): Promise<void> {
  let nextAllowedAt: Date | null;
  try {
    nextAllowedAt = await acquireProviderRequestSlot(key, intervalMs);
  } catch (error) {
    console.error("Could not reserve a Gigzhub request slot:", error);
    throw new OrderProviderError("Gigzhub is temporarily unavailable. No order was created; try again shortly.");
  }
  if (nextAllowedAt) throw new OrderProviderError(limitedMessage, 429);
}

async function checkMtnRecipient(
  product: { kind: string; code: string; providerProductCode: string | null; network: { slug: string } },
  recipientMsisdn: string,
  provider = getFulfillmentProvider(),
): Promise<void> {
  if (product.kind !== "data" || product.network.slug !== "mtn") return;
  if (provider.name === "mock") return;
  const offerSlug = product.providerProductCode;
  if (!offerSlug) {
    throw new OrderValidationError(`${product.code} is not mapped to an active Gigzhub offer. Please contact support.`);
  }
  await requireProviderSlot("gigzhub:beneficiary-single", 2_100, "MTN recipient checks are temporarily rate-limited. Try again shortly.");
  try {
    const result = await provider.checkBeneficiary(offerSlug, recipientMsisdn);
    if (!result.skipped && !result.eligible) {
      throw new OrderValidationError(result.message || "This MTN number cannot receive the selected bundle.");
    }
  } catch (error) {
    if (error instanceof OrderValidationError) throw error;
    console.error("Gigzhub MTN beneficiary check failed:", error);
    throw new OrderProviderError("MTN eligibility could not be verified. No order was created; try again shortly.");
  }
}

async function validateBulkEligibility(
  products: Array<{
    kind: string;
    code: string;
    dataAmount: string | null;
    providerProductCode: string | null;
    network: { slug: string };
  }>,
  phones: string[],
  provider = getFulfillmentProvider(),
): Promise<void> {
  for (const product of products) await ensureMappedDataProduct(product, provider.name);
  if (provider.name === "mock" || products[0]?.network.slug !== "mtn") return;
  const offerSlug = products[0]?.providerProductCode;
  if (!offerSlug || products.some((product) => product.providerProductCode !== offerSlug)) {
    throw new OrderValidationError("A bulk order must use products from the same mapped Gigzhub offer.");
  }
  await requireProviderSlot("gigzhub:beneficiary-bulk", 6_100, "MTN bulk recipient checks are temporarily rate-limited. Try again shortly.");
  try {
    const result = await provider.checkBeneficiariesBulk(offerSlug, phones);
    if (result.accepted.length + result.rejected.length !== phones.length) {
      throw new Error("Gigzhub returned an incomplete bulk eligibility result.");
    }
    if (result.rejected.length) {
      const rejected = new Map(result.rejected.map((item) => [canonicalPhone(item.phone), item]));
      const detail = phones
        .map(canonicalPhone)
        .map((phone) => rejected.get(phone))
        .find((item) => item !== undefined);
      throw new OrderValidationError(
        detail ? `${detail.phone}: ${detail.message}` : "One or more MTN numbers cannot receive this offer.",
      );
    }
  } catch (error) {
    if (error instanceof OrderValidationError) throw error;
    console.error("Gigzhub bulk beneficiary check failed:", error);
    throw new OrderProviderError("MTN eligibility could not be verified. No bulk order was created; try again shortly.");
  }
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
  const provider = getFulfillmentProvider();
  await ensureMappedDataProduct(product, provider.name);
  if (product.kind === "data" && input.recipientMsisdn) {
    await checkMtnRecipient(product, input.recipientMsisdn, provider);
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
  const provider = getFulfillmentProvider();
  await ensureMappedDataProduct(product, provider.name);
  if (product.kind === "data" && input.recipientMsisdn) {
    await checkMtnRecipient(product, input.recipientMsisdn, provider);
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
  const provider = getFulfillmentProvider();
  await ensureMappedDataProduct(product, provider.name);
  if (product.kind === "data") await checkMtnRecipient(product, input.recipientMsisdn, provider);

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

export async function createApiWalletBulkOrders(input: {
  userId: string;
  role: string;
  idempotencyKey: string;
  items: Array<{ productCode: string; recipientMsisdn: string }>;
}) {
  if (input.items.length < 1 || input.items.length > 100) {
    throw new OrderValidationError("A bulk order must contain between 1 and 100 recipients.");
  }
  const normalizedItems = input.items.map((item) => ({
    productCode: item.productCode,
    recipientMsisdn: normalizeMsisdn(item.recipientMsisdn),
  }));
  const requestHash = createHash("sha256").update(JSON.stringify(normalizedItems)).digest("hex");
  const existing = await prisma.bulkOrderBatch.findUnique({
    where: { userId_idempotencyKey: { userId: input.userId, idempotencyKey: input.idempotencyKey } },
    include: { orders: { orderBy: { bulkIndex: "asc" }, include: { product: true } } },
  });
  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw new OrderValidationError("This Idempotency-Key was already used for a different bulk order.");
    }
    return { batch: existing, orders: existing.orders, replayed: true };
  }

  const uniqueCodes = [...new Set(normalizedItems.map((item) => item.productCode))];
  const catalogProducts = await prisma.product.findMany({
    where: { code: { in: uniqueCodes }, active: true, network: { active: true } },
    include: { tierPrices: true, network: true },
  });
  const productByCode = new Map(catalogProducts.map((product) => [product.code, product]));
  const products = normalizedItems.map((item) => {
    const product = productByCode.get(item.productCode);
    if (!product || product.kind !== "data") {
      throw new OrderValidationError(`${item.productCode} is not an available data product.`);
    }
    return product;
  });
  const firstProduct = products[0];
  if (!firstProduct || products.some((product) =>
    product.networkId !== firstProduct.networkId ||
    product.providerProductCode !== firstProduct.providerProductCode,
  )) {
    throw new OrderValidationError("A bulk order must use one network and one Gigzhub offer.");
  }
  const provider = getFulfillmentProvider();
  await validateBulkEligibility(products, normalizedItems.map((item) => item.recipientMsisdn), provider);

  const amounts = products.map((product) => new Prisma.Decimal(priceFor(product, input.role).toFixed(2)));
  const totalAmount = amounts.reduce((total, amount) => total.add(amount), new Prisma.Decimal(0));
  const ref = `DDB-${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const [account] = await tx.$queryRaw<Array<{ id: string; walletBalance: Prisma.Decimal }>>`
        SELECT "id", "walletBalance" FROM "User" WHERE "id" = ${input.userId} FOR UPDATE
      `;
      if (!account || account.walletBalance.lessThan(totalAmount)) {
        throw new Error("Insufficient wallet balance.");
      }
      const batch = await tx.bulkOrderBatch.create({
        data: {
          ref,
          userId: input.userId,
          idempotencyKey: input.idempotencyKey,
          requestHash,
          totalAmount,
        },
      });
      await tx.user.update({
        where: { id: input.userId },
        data: { walletBalance: { decrement: totalAmount } },
      });
      await tx.walletLedgerEntry.create({
        data: {
          userId: input.userId,
          amount: totalAmount.negated(),
          kind: "bulk_order_debit",
          reference: `bulk:${batch.ref}`,
          description: `Wallet payment for bulk order batch ${batch.ref}`,
        },
      });

      const orders = [];
      for (let index = 0; index < normalizedItems.length; index += 1) {
        const item = normalizedItems[index];
        const product = products[index];
        const amount = amounts[index];
        const created = await tx.order.create({
          data: {
            ref: `DDH-${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`,
            bulkBatchId: batch.id,
            bulkIndex: index,
            userId: input.userId,
            productId: product.id,
            recipientMsisdn: item.recipientMsisdn,
            price: amount,
            status: OrderStatus.wallet_reserved,
            paymentMethod: "wallet",
            idempotencyKey: `bulk:${batch.id}:${index}`,
            nonRefundableAck: true,
          },
        });
        await tx.job.create({
          data: {
            type: "dispatch_order",
            key: `dispatch:${created.id}`,
            payload: { orderId: created.id },
          },
        });
        orders.push({ ...created, product });
      }
      return { batch, orders };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { ...result, replayed: false };
  } catch (error) {
    const replay = await prisma.bulkOrderBatch.findUnique({
      where: { userId_idempotencyKey: { userId: input.userId, idempotencyKey: input.idempotencyKey } },
      include: { orders: { orderBy: { bulkIndex: "asc" }, include: { product: true } } },
    });
    if (replay) {
      if (replay.requestHash !== requestHash) {
        throw new OrderValidationError("This Idempotency-Key was already used for a different bulk order.");
      }
      return { batch: replay, orders: replay.orders, replayed: true };
    }
    throw error;
  }
}
