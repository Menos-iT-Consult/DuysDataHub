import { createHmac } from "node:crypto";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  prisma: {
    $transaction: vi.fn(),
  },
  tx: {
    order: { findFirst: vi.fn(), updateMany: vi.fn() },
    providerEvent: { create: vi.fn() },
    resellerWithdrawal: { findUnique: vi.fn(), updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    job: { upsert: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));

import { POST } from "./route";

function signedRequest(payload: unknown) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = Buffer.from(JSON.stringify(payload));
  const signature = createHmac("sha256", process.env.MOOLRE_WEBHOOK_SECRET!)
    .update(`${timestamp}.`)
    .update(body)
    .digest("hex");
  return new Request("https://app.example/api/webhooks/moolre", {
    method: "POST",
    headers: { "x-moolre-signature": `t=${timestamp},v1=${signature}` },
    body,
  });
}

describe("Moolre webhook event idempotency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MOOLRE_WEBHOOK_SECRET = "test-webhook-secret";
    delete process.env.PAYMENT_PROVIDER;
    delete process.env.MOOLRE_AUTO_CONFIRM_LIMIT;
    delete process.env.MOOLRE_ACCOUNT_NUMBER;
    mocks.tx.order.findFirst.mockResolvedValue({
      id: "order-id",
      ref: "DDH-ref",
      status: "pending_payment",
      price: new Prisma.Decimal("10.00"),
      currency: "GHS",
    });
    mocks.tx.providerEvent.create.mockResolvedValue({ id: "event-id" });
    mocks.tx.order.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.resellerWithdrawal.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.auditLog.create.mockResolvedValue({});
    mocks.tx.job.upsert.mockResolvedValue({});
    mocks.prisma.$transaction.mockImplementation((callback: (tx: typeof mocks.tx) => unknown) =>
      callback(mocks.tx),
    );
  });

  afterEach(() => {
    delete process.env.MOOLRE_WEBHOOK_SECRET;
    delete process.env.MOOLRE_AUTO_CONFIRM_LIMIT;
    delete process.env.MOOLRE_ACCOUNT_NUMBER;
  });

  it("creates only one fulfillment job for a repeated signed payment event", async () => {
    const request = () => signedRequest({
      event_id: "evt-0123456789abcdef01234567",
      event: "payment.succeeded",
      status: 1,
      code: "P01",
      data: {
        txstatus: 1,
        amount: "10.00",
        accountnumber: "wallet-1",
        transactionid: "provider-tx-1",
        externalref: "DDH-ref",
      },
    });

    const first = await POST(request());
    expect(first.status).toBe(200);
    mocks.tx.providerEvent.create.mockRejectedValueOnce(Object.assign(new Error("duplicate"), { code: "P2002" }));
    const repeated = await POST(request());
    expect(await repeated.json()).toEqual({ received: true, duplicate: true });
    expect(mocks.tx.job.upsert).toHaveBeenCalledOnce();
    expect(mocks.tx.order.updateMany).toHaveBeenCalledOnce();
  });

  it("records an ops-approved payout as paid from the signed payout webhook", async () => {
    mocks.tx.resellerWithdrawal.findUnique.mockResolvedValue({
      id: "withdrawal-1",
      status: "processing",
      amount: new Prisma.Decimal("20.00"),
      receiver: "0240000000",
    });
    const request = signedRequest({
      status: 1,
      code: "P11",
      data: {
        event: "payout.succeeded",
        event_id: "evt-0123456789abcdef01234568",
        hooks: [{
          code: "SS01",
          data: {
            txstatus: 1,
            externalref: "WDR-123",
            transactionid: "payout-tx-1",
            amount: "20.00",
            payee: "0240000000",
            fee: "0.05",
          },
        }],
      },
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(mocks.tx.resellerWithdrawal.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "withdrawal-1", status: { in: ["processing"] } },
      data: expect.objectContaining({ status: "paid", fee: "0.05", transactionId: "payout-tx-1" }),
    }));
  });
});
