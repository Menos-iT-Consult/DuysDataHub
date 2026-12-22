import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: { $transaction: vi.fn() },
  tx: {
    user: { create: vi.fn() },
    auditLog: { create: vi.fn() },
  },
  consumeRateLimit: vi.fn(),
  rateLimitKey: vi.fn(),
  hashPassword: vi.fn(),
  isSameOrigin: vi.fn(),
  sessionExpiry: vi.fn(),
  signSession: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
  rateLimitKey: mocks.rateLimitKey,
}));
vi.mock("@/lib/password", () => ({ hashPassword: mocks.hashPassword }));
vi.mock("@/lib/request-security", () => ({ isSameOrigin: mocks.isSameOrigin }));
vi.mock("@/lib/session", () => ({
  sessionCookieName: "duys_session",
  sessionExpiry: mocks.sessionExpiry,
  signSession: mocks.signSession,
}));

import { POST } from "./route";

function request(body: unknown): Request {
  return new Request("https://example.test/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("reseller registration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isSameOrigin.mockReturnValue(true);
    mocks.consumeRateLimit.mockResolvedValue(true);
    mocks.rateLimitKey.mockReturnValue("partner-signup:test");
    mocks.hashPassword.mockReturnValue("scrypt$hash");
    mocks.sessionExpiry.mockReturnValue(2_000_000_000);
    mocks.signSession.mockReturnValue("signed-session-token");
    mocks.tx.user.create.mockResolvedValue({
      id: "agent-1",
      email: "agent@example.com",
      name: "Ama Mensah",
      username: "ama-mensah",
      role: "agent",
    });
    mocks.tx.auditLog.create.mockResolvedValue({});
    mocks.prisma.$transaction.mockImplementation(async (callback: (tx: typeof mocks.tx) => unknown) =>
      callback(mocks.tx),
    );
  });

  it("creates an agent account, audits the registration, and signs the new partner in", async () => {
    const response = await POST(request({
      name: " Ama Mensah ",
      username: "Ama-Mensah",
      email: "Agent@Example.com",
      password: "Passw0rd",
      role: "super_admin",
    }));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      user: { email: "agent@example.com", username: "ama-mensah", role: "agent" },
    });
    expect(mocks.tx.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        name: "Ama Mensah",
        username: "ama-mensah",
        storeSlug: "ama-mensah",
        storeName: "Ama Mensah",
        email: "agent@example.com",
        passwordHash: "scrypt$hash",
        role: "agent",
      }),
    }));
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "user.self_registered", entityId: "agent-1" }),
    }));
    expect(response.headers.get("set-cookie")).toContain("duys_session=signed-session-token");
  });

  it("rejects short passwords and rate-limited requests without creating accounts", async () => {
    const invalid = await POST(request({
      name: "Ama Mensah",
      username: "ama-mensah",
      email: "agent@example.com",
      password: "1234567",
    }));
    expect(invalid.status).toBe(422);

    mocks.consumeRateLimit.mockResolvedValue(false);
    const limited = await POST(request({
      name: "Ama Mensah",
      username: "ama-mensah",
      email: "agent@example.com",
      password: "Passw0rd",
    }));
    expect(limited.status).toBe(429);
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects cross-origin account creation", async () => {
    mocks.isSameOrigin.mockReturnValue(false);
    const response = await POST(request({
      name: "Ama Mensah",
      username: "ama-mensah",
      email: "agent@example.com",
      password: "Passw0rd",
    }));

    expect(response.status).toBe(403);
    expect(mocks.consumeRateLimit).not.toHaveBeenCalled();
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns a conflict when the email is already registered", async () => {
    const duplicate = Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
    mocks.prisma.$transaction.mockRejectedValue(duplicate);
    const response = await POST(request({
      name: "Ama Mensah",
      username: "ama-mensah",
      email: "agent@example.com",
      password: "Passw0rd",
    }));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: "That email or username is already in use." });
  });

  it("rejects reserved or invalid usernames", async () => {
    const response = await POST(request({
      name: "Ama Mensah",
      username: "admin",
      email: "agent@example.com",
      password: "Passw0rd",
    }));

    expect(response.status).toBe(422);
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });
});
