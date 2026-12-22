import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  prisma: {
    order: { findUnique: vi.fn(), create: vi.fn() },
    product: { findFirst: vi.fn(), findMany: vi.fn() },
    user: { findUnique: vi.fn() },
    bulkOrderBatch: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
  tx: {
    $queryRaw: vi.fn(),
    user: { update: vi.fn() },
    order: { create: vi.fn() },
    bulkOrderBatch: { create: vi.fn() },
    walletLedgerEntry: { create: vi.fn() },
    job: { create: vi.fn() },
  },
  provider: {
    name: "mock",
    checkBeneficiary: vi.fn(),
    checkBeneficiariesBulk: vi.fn(),
  },
  acquireProviderRequestSlot: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/providers/fulfillment", () => ({ getFulfillmentProvider: () => mocks.provider }));
vi.mock("@/lib/provider-rate-limit", () => ({ acquireProviderRequestSlot: mocks.acquireProviderRequestSlot }));
vi.mock("@/lib/gigzhub-admin", () => ({
  getCachedGigzhubOffers: vi.fn().mockResolvedValue({ offers: [], syncedAt: null }),
  isValidGigzhubProductMapping: vi.fn().mockReturnValue(true),
}));

import { createApiWalletBulkOrders, createApiWalletOrder, createGuestOrder, createStorefrontOrder } from "./order-service";

describe("createApiWalletOrder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.provider.name = "mock";
    mocks.provider.checkBeneficiary.mockResolvedValue({ eligible: true, skipped: true, message: "", code: null });
    mocks.provider.checkBeneficiariesBulk.mockResolvedValue({ accepted: [], rejected: [] });
    mocks.acquireProviderRequestSlot.mockResolvedValue(null);
    mocks.prisma.order.findUnique.mockResolvedValue(null);
    mocks.prisma.product.findFirst.mockResolvedValue({
      id: "product-1",
      code: "MTN-1GB",
      kind: "data",
      dataAmount: "1 GB",
      providerProductCode: null,
      retailPrice: new Prisma.Decimal("10.00"),
      tierPrices: [{ role: "agent", price: new Prisma.Decimal("9.00") }],
      network: { slug: "mtn" },
    });
    mocks.prisma.product.findMany.mockResolvedValue([]);
    mocks.prisma.bulkOrderBatch.findUnique.mockResolvedValue(null);
    mocks.tx.$queryRaw.mockResolvedValue([{ id: "user-1", walletBalance: new Prisma.Decimal("20.00") }]);
    mocks.tx.user.update.mockResolvedValue({});
    mocks.tx.bulkOrderBatch.create.mockResolvedValue({ id: "batch-1", ref: "DDB-BATCH" });
    mocks.tx.order.create.mockResolvedValue({
      id: "order-1",
      ref: "DDH-ref",
      status: "wallet_reserved",
      price: new Prisma.Decimal("9.00"),
    });
    mocks.tx.walletLedgerEntry.create.mockResolvedValue({});
    mocks.tx.job.create.mockResolvedValue({});
    mocks.prisma.$transaction.mockImplementation((callback: (tx: typeof mocks.tx) => unknown) =>
      callback(mocks.tx),
    );
  });

  it("debits the tier price and appends the ledger/order/job in the same transaction", async () => {
    const result = await createApiWalletOrder({
      userId: "user-1",
      role: "agent",
      idempotencyKey: "client-123",
      productCode: "MTN-1GB",
      recipientMsisdn: "0240000000",
    });

    expect(result.replayed).toBe(false);
    expect(mocks.prisma.$transaction).toHaveBeenCalledOnce();
    expect(mocks.tx.$queryRaw).toHaveBeenCalledOnce();
    expect(mocks.tx.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { walletBalance: { decrement: new Prisma.Decimal("9.00") } },
    });
    expect(mocks.tx.order.create).toHaveBeenCalledOnce();
    expect(mocks.tx.walletLedgerEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ amount: new Prisma.Decimal("-9.00"), kind: "order_debit" }),
    }));
    expect(mocks.tx.job.create).toHaveBeenCalledOnce();
  });

  it("does not create an order or ledger entry when there is not enough balance", async () => {
    mocks.tx.$queryRaw.mockResolvedValue([]);
    await expect(createApiWalletOrder({
      userId: "user-1",
      role: "agent",
      idempotencyKey: "client-123",
      productCode: "MTN-1GB",
      recipientMsisdn: "0240000000",
    })).rejects.toThrow("Insufficient wallet balance.");
    expect(mocks.tx.order.create).not.toHaveBeenCalled();
    expect(mocks.tx.walletLedgerEntry.create).not.toHaveBeenCalled();
    expect(mocks.tx.job.create).not.toHaveBeenCalled();
  });

  it("returns an earlier order for the same account idempotency key without another debit", async () => {
    const existing = { id: "order-1", ref: "DDH-ref" };
    mocks.prisma.order.findUnique.mockResolvedValue(existing);
    const result = await createApiWalletOrder({
      userId: "user-1",
      role: "agent",
      idempotencyKey: "client-123",
      productCode: "MTN-1GB",
      recipientMsisdn: "0240000000",
    });
    expect(result).toEqual({ order: existing, replayed: true });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("checks MTN eligibility before creating a guest order", async () => {
    mocks.provider.name = "gigzhub";
    mocks.prisma.product.findFirst.mockResolvedValue({
      id: "product-1",
      code: "MTN-1GB",
      kind: "data",
      dataAmount: "1 GB",
      providerProductCode: "mtn_data_bundle",
      retailPrice: new Prisma.Decimal("10.00"),
      tierPrices: [],
      network: { slug: "mtn" },
    });
    mocks.provider.checkBeneficiary.mockResolvedValue({
      eligible: false,
      skipped: false,
      message: "Recipient is ineligible.",
      code: "NOT_ELIGIBLE",
    });

    await expect(createGuestOrder({
      productCode: "MTN-1GB",
      recipientMsisdn: "0240000000",
    })).rejects.toThrow("Recipient is ineligible.");
    expect(mocks.provider.checkBeneficiary).toHaveBeenCalledWith("mtn_data_bundle", "0240000000");
    expect(mocks.prisma.order.create).not.toHaveBeenCalled();
  });

  it("does not create a paid guest order before an unmapped live product is corrected", async () => {
    mocks.provider.name = "gigzhub";
    await expect(createGuestOrder({
      productCode: "MTN-1GB",
      recipientMsisdn: "0240000000",
    })).rejects.toThrow("not mapped to an active Gigzhub offer");
    expect(mocks.provider.checkBeneficiary).not.toHaveBeenCalled();
    expect(mocks.prisma.order.create).not.toHaveBeenCalled();
  });

  it("reserves a whole bulk batch with one ledger debit and dispatch job per row", async () => {
    mocks.provider.name = "gigzhub";
    mocks.provider.checkBeneficiariesBulk.mockResolvedValue({ accepted: ["233240000000", "233550000000"], rejected: [] });
    mocks.prisma.product.findMany.mockResolvedValue([{
      id: "product-1",
      code: "MTN-1GB",
      kind: "data",
      dataAmount: "1 GB",
      providerProductCode: "mtn_data_bundle",
      networkId: "mtn-id",
      network: { slug: "mtn" },
      retailPrice: new Prisma.Decimal("10.00"),
      tierPrices: [{ role: "agent", price: new Prisma.Decimal("9.00") }],
    }]);
    mocks.tx.order.create.mockImplementation(({ data }: { data: { ref: string; price: Prisma.Decimal; status: string } }) =>
      Promise.resolve({ id: `order-${mocks.tx.order.create.mock.calls.length}`, ...data }),
    );

    const result = await createApiWalletBulkOrders({
      userId: "user-1",
      role: "agent",
      idempotencyKey: "batch-123",
      items: [
        { productCode: "MTN-1GB", recipientMsisdn: "0240000000" },
        { productCode: "MTN-1GB", recipientMsisdn: "0550000000" },
      ],
    });

    expect(result.replayed).toBe(false);
    expect(result.batch.ref).toBe("DDB-BATCH");
    expect(result.orders).toHaveLength(2);
    expect(mocks.tx.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { walletBalance: { decrement: new Prisma.Decimal("18.00") } },
    });
    expect(mocks.tx.walletLedgerEntry.create).toHaveBeenCalledOnce();
    expect(mocks.tx.walletLedgerEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ amount: new Prisma.Decimal("-18.00"), kind: "bulk_order_debit" }),
    }));
    expect(mocks.tx.order.create).toHaveBeenCalledTimes(2);
    expect(mocks.tx.job.create).toHaveBeenCalledTimes(2);
    expect(mocks.provider.checkBeneficiariesBulk).toHaveBeenCalledOnce();
  });

  it("rejects an idempotency key reused for different bulk rows", async () => {
    mocks.prisma.bulkOrderBatch.findUnique.mockResolvedValue({ requestHash: "different", orders: [] });
    await expect(createApiWalletBulkOrders({
      userId: "user-1",
      role: "agent",
      idempotencyKey: "batch-123",
      items: [{ productCode: "MTN-1GB", recipientMsisdn: "0240000000" }],
    })).rejects.toThrow("already used for a different bulk order");
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects batches over the recipient limit before loading products", async () => {
    await expect(createApiWalletBulkOrders({
      userId: "user-1",
      role: "agent",
      idempotencyKey: "batch-too-large",
      items: Array.from({ length: 101 }, () => ({
        productCode: "MTN-1GB",
        recipientMsisdn: "0240000000",
      })),
    })).rejects.toThrow("between 1 and 100 recipients");
    expect(mocks.prisma.bulkOrderBatch.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.product.findMany).not.toHaveBeenCalled();
  });

  it("creates a pending store order at the reseller-set selling price and records the agent cost", async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({
      id: "reseller-1",
      storeName: "Ama Data",
      storeSlug: "ama-data",
      role: "agent",
    });
    mocks.prisma.product.findFirst.mockResolvedValue({
      id: "product-1",
      code: "MTN-1GB",
      kind: "data",
      retailPrice: new Prisma.Decimal("12.00"),
      tierPrices: [{ role: "agent", price: new Prisma.Decimal("9.00") }],
      storePrices: [{ price: new Prisma.Decimal("11.00") }],
      network: { slug: "mtn" },
    });
    mocks.prisma.order.create.mockResolvedValue({
      ref: "DDH-store",
      status: "pending_payment",
      price: new Prisma.Decimal("11.00"),
      currency: "GHS",
    });

    await createStorefrontOrder({
      storeSlug: "ama-data",
      productCode: "MTN-1GB",
      recipientMsisdn: "0240000000",
    });

    expect(mocks.prisma.order.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        storeOwnerId: "reseller-1",
        storefrontSlug: "ama-data",
        resellerCost: "9.00",
        price: "11.00",
        status: "pending_payment",
      }),
    }));
  });

  it("rejects a storefront price below the current admin-set agent price", async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({
      id: "reseller-1",
      storeName: "Ama Data",
      storeSlug: "ama-data",
      role: "agent",
    });
    mocks.prisma.product.findFirst.mockResolvedValue({
      id: "product-1",
      code: "MTN-1GB",
      kind: "data",
      retailPrice: new Prisma.Decimal("12.00"),
      tierPrices: [{ role: "agent", price: new Prisma.Decimal("9.00") }],
      storePrices: [{ price: new Prisma.Decimal("8.99") }],
      network: { slug: "mtn" },
    });

    await expect(createStorefrontOrder({
      storeSlug: "ama-data",
      productCode: "MTN-1GB",
      recipientMsisdn: "0240000000",
    })).rejects.toThrow("below the current minimum");
    expect(mocks.prisma.order.create).not.toHaveBeenCalled();
  });
});
