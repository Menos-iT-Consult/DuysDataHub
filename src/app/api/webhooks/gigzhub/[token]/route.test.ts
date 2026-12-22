import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: {
    order: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  tx: {
    providerEvent: { create: vi.fn() },
    job: { upsert: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));

import { POST } from "./route";

const token = "z".repeat(40);

function request(body: unknown) {
  return new Request(`https://duys.example/api/webhooks/gigzhub/${token}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("Gigzhub callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GIGZHUB_WEBHOOK_TOKEN = token;
    mocks.prisma.order.findFirst.mockResolvedValue({
      id: "local-order-id",
      ref: "DDH-LOCAL",
      providerRef: "ORD-REF",
      status: "dispatching",
    });
    mocks.tx.providerEvent.create.mockResolvedValue({ id: "event-id" });
    mocks.tx.job.upsert.mockResolvedValue({});
    mocks.prisma.$transaction.mockImplementation((callback: (tx: typeof mocks.tx) => unknown) =>
      callback(mocks.tx),
    );
  });

  afterEach(() => {
    delete process.env.GIGZHUB_WEBHOOK_TOKEN;
  });

  it("authenticates callback URL token before querying orders", async () => {
    const response = await POST(
      new Request("https://duys.example/api/webhooks/gigzhub/wrong-token", { method: "POST", body: "{}" }),
      { params: Promise.resolve({ token: "wrong-token" }) },
    );
    expect(response.status).toBe(401);
    expect(mocks.prisma.order.findFirst).not.toHaveBeenCalled();
  });

  it("uses callbacks only to enqueue a verified provider status lookup", async () => {
    const response = await POST(request({
      event: "order.status.updated",
      orderId: "ORD-000067",
      reference: "ORD-REF",
      status: "delivered",
      recipient: "233240000000",
      volume: 1,
      timestamp: "2026-12-22T18:00:00.000Z",
    }), { params: Promise.resolve({ token }) });

    expect(response.status).toBe(202);
    expect(mocks.tx.providerEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        provider: "gigzhub",
        orderRef: "DDH-LOCAL",
        payload: expect.not.objectContaining({ recipient: expect.anything() }),
      }),
    }));
    expect(mocks.tx.job.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: "poll:local-order-id" },
      create: expect.objectContaining({
        type: "poll_dispatch",
        payload: { orderId: "local-order-id", providerRef: "ORD-REF" },
      }),
    }));
  });

  it("acknowledges duplicate notification payloads without queuing a second job", async () => {
    mocks.tx.providerEvent.create.mockRejectedValueOnce(Object.assign(new Error("duplicate"), { code: "P2002" }));
    const response = await POST(request({
      event: "order.status.updated",
      reference: "ORD-REF",
      status: "delivered",
    }), { params: Promise.resolve({ token }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, duplicate: true });
    expect(mocks.tx.job.upsert).not.toHaveBeenCalled();
  });
});
