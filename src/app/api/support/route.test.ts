import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: {
    platformSetting: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));

import { GET } from "./route";

function request(path: string) {
  return new Request(`https://example.test${path}`);
}

describe("public WhatsApp support contact", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns the normalized general support number", async () => {
    mocks.prisma.platformSetting.findUnique.mockResolvedValue({ value: "024 123 4567" });

    const response = await GET(request("/api/support"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ whatsappNumber: "233241234567" });
    expect(mocks.prisma.platformSetting.findUnique).toHaveBeenCalledWith({
      where: { key: "whatsapp_support_number" },
    });
  });

  it("returns the reseller number without falling back to general support", async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({
      role: "agent",
      storeWhatsappNumber: "+233 55 123 4567",
    });

    const response = await GET(request("/api/support?storeSlug=ama-store"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ whatsappNumber: "233551234567" });
    expect(mocks.prisma.platformSetting.findUnique).not.toHaveBeenCalled();
  });

  it("keeps WhatsApp unavailable when a reseller has not configured a number", async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({ role: "b2b", storeWhatsappNumber: null });

    const response = await GET(request("/api/support?storeSlug=ama-store"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ whatsappNumber: null });
    expect(mocks.prisma.platformSetting.findUnique).not.toHaveBeenCalled();
  });
});
