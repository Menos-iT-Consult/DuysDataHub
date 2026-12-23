import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  isSameOrigin: vi.fn(),
  prisma: {
    platformSetting: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
  tx: {
    platformSetting: { upsert: vi.fn(), deleteMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock("@/lib/admin", () => ({
  getAdminUser: mocks.getAdminUser,
  forbidden: () => Response.json({ error: "Operations access is required." }, { status: 403 }),
}));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/request-security", () => ({ isSameOrigin: mocks.isSameOrigin }));

import { GET, PATCH } from "./route";

function request(body: unknown) {
  return new Request("https://example.test/api/admin/settings", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("admin WhatsApp support setting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAdminUser.mockResolvedValue({ id: "ops-1" });
    mocks.isSameOrigin.mockReturnValue(true);
    mocks.prisma.$transaction.mockImplementation(async (callback: (tx: typeof mocks.tx) => unknown) =>
      callback(mocks.tx),
    );
    mocks.tx.platformSetting.upsert.mockResolvedValue({});
    mocks.tx.platformSetting.deleteMany.mockResolvedValue({ count: 1 });
    mocks.tx.auditLog.create.mockResolvedValue({});
  });

  it("normalizes the saved number before storing and audits the configuration", async () => {
    const response = await PATCH(request({ whatsappSupportNumber: "024 123 4567" }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ whatsappSupportNumber: "233241234567" });
    expect(mocks.tx.platformSetting.upsert).toHaveBeenCalledWith({
      where: { key: "whatsapp_support_number" },
      create: { key: "whatsapp_support_number", value: "233241234567" },
      update: { value: "233241234567" },
    });
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "support.whatsapp_number_updated" }),
    }));
  });

  it("rejects invalid numbers and removes the setting when cleared", async () => {
    const invalid = await PATCH(request({ whatsappSupportNumber: "not a phone number" }));
    expect(invalid.status).toBe(422);
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();

    const cleared = await PATCH(request({ whatsappSupportNumber: "" }));
    expect(cleared.status).toBe(200);
    await expect(cleared.json()).resolves.toEqual({ whatsappSupportNumber: null });
    expect(mocks.tx.platformSetting.deleteMany).toHaveBeenCalledWith({
      where: { key: "whatsapp_support_number" },
    });
  });

  it("requires an operations account to read the setting", async () => {
    mocks.getAdminUser.mockResolvedValue(null);

    const response = await GET();

    expect(response.status).toBe(403);
    expect(mocks.prisma.platformSetting.findUnique).not.toHaveBeenCalled();
  });
});
