import { createHmac } from "node:crypto";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  prisma: {
    order: { findFirst: vi.fn(), updateMany: vi.fn() },
    providerEvent: { create: vi.fn(), update: vi.fn() },
    job: { upsert: vi.fn() },
    $transaction: vi.fn(),
  },
  tx: {
    order: { updateMany: vi.fn() },
    providerEvent: { create: vi.fn(), update: vi.fn() },
    job: { upsert: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));

import { POST } from "./route";

describe("Moolre webhook event idempotency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MOOLRE_WEBHOOK_SECRET = "test-webhook-secret";
    delete process.env.PAYMENT_PROVIDER;
    delete process.env.MOOLRE_AUTO_CONFIRM_LIMIT;
    mocks.prisma.order.findFirst.mockResolvedValue({
      id: "order-id",
      ref: "DDH-ref",
      status: "pending_payment",
      price: new Prisma.Decimal("10.00"),
      currency: "GHS",
    });
    mocks.tx.providerEvent.create.mockResolvedValue({ id: "event-id" });
    mocks.tx.providerEvent.update.mockResolvedValue({});
    mocks.tx.order.updateMany.mockResolvedValue({ count: 1 });
    mocks.tx.job.upsert.mockResolvedValue({});
    mocks.prisma.$transaction.mockImplementation((callback: (tx: typeof mocks.tx) => unknown) =>
      callback(mocks.tx),
    );
  });

  afterEach(() => {
    delete process.env.MOOLRE_WEBHOOK_SECRET;
    delete process.env.MOOLRE_AUTO_CONFIRM_LIMIT;
  });

  it("creates only one fulfillment job for a repeated provider event ID", async () => {
    const body = Buffer.from(JSON.stringify({
      event_id: "moolre-event-1",
      externalref: "DDH-ref",
      status: "P01",
      amount: "10.00",
      currency: "GHS",
    }));
    const signature = createHmac("sha256", process.env.MOOLRE_WEBHOOK_SECRET!).update(body).digest("hex");
    const request = () => new Request("https://app.example/api/webhooks/moolre", {
      method: "POST",
      headers: { "x-moolre-signature": signature },
      body,
    });

    const first = await POST(request());
    expect(first.status).toBe(200);
    mocks.tx.providerEvent.create.mockRejectedValueOnce(Object.assign(new Error("duplicate"), { code: "P2002" }));
    const repeated = await POST(request());
    expect(await repeated.json()).toEqual({ received: true, duplicate: true });
    expect(mocks.tx.job.upsert).toHaveBeenCalledOnce();
    expect(mocks.tx.order.updateMany).toHaveBeenCalledOnce();
  });
});
