import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  isSameOrigin: vi.fn(),
  prisma: {
    user: { findUniqueOrThrow: vi.fn() },
    $transaction: vi.fn(),
  },
  tx: {
    user: { update: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock("@/lib/session", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/lib/request-security", () => ({ isSameOrigin: mocks.isSameOrigin }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));

import { PATCH } from "./route";

function request(body: unknown) {
  return new Request("https://example.test/api/portal/store", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const profile = {
  storeName: "Ama Data",
  storeSlug: "ama-data",
  whatsappNumber: "024 123 4567",
};

describe("reseller storefront support number", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSessionUser.mockResolvedValue({ id: "agent-1", role: "agent" });
    mocks.isSameOrigin.mockReturnValue(true);
    mocks.prisma.$transaction.mockImplementation(async (callback: (tx: typeof mocks.tx) => unknown) =>
      callback(mocks.tx),
    );
    mocks.tx.user.update.mockResolvedValue({});
    mocks.tx.auditLog.create.mockResolvedValue({});
  });

  it("saves a normalized reseller WhatsApp number with the storefront profile", async () => {
    const response = await PATCH(request(profile));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ...profile,
      whatsappNumber: "233241234567",
      url: "/store/ama-data",
    });
    expect(mocks.tx.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        storeWhatsappNumber: "233241234567",
      }),
    }));
  });

  it("rejects an invalid reseller number without updating the profile", async () => {
    const response = await PATCH(request({ ...profile, whatsappNumber: "123" }));

    expect(response.status).toBe(422);
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("preserves an existing support number when an older profile client omits the field", async () => {
    const legacyProfile = { storeName: profile.storeName, storeSlug: profile.storeSlug };
    const response = await PATCH(request(legacyProfile));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ...legacyProfile,
      url: "/store/ama-data",
    });
    expect(mocks.tx.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ storeWhatsappNumber: expect.anything() }),
    }));
  });
});
