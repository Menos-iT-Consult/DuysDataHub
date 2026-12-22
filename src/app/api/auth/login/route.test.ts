import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: { $queryRaw: vi.fn(), user: { findFirst: vi.fn() } },
  verifyPassword: vi.fn(),
  isSameOrigin: vi.fn(),
  sessionExpiry: vi.fn(),
  signSession: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/password", () => ({ verifyPassword: mocks.verifyPassword }));
vi.mock("@/lib/request-security", () => ({ isSameOrigin: mocks.isSameOrigin }));
vi.mock("@/lib/session", () => ({
  sessionCookieName: "duys_session",
  sessionExpiry: mocks.sessionExpiry,
  signSession: mocks.signSession,
}));

import { POST } from "./route";

function request(body: unknown): Request {
  return new Request("https://example.test/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("partner login identifiers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isSameOrigin.mockReturnValue(true);
    mocks.prisma.$queryRaw.mockResolvedValue([{ count: 1 }]);
    mocks.prisma.user.findFirst.mockResolvedValue({
      id: "agent-1",
      email: "agent@example.com",
      username: "ama-mensah",
      role: "agent",
      passwordHash: "stored-hash",
    });
    mocks.verifyPassword.mockReturnValue(true);
    mocks.sessionExpiry.mockReturnValue(2_000_000_000);
    mocks.signSession.mockReturnValue("signed-session-token");
  });

  it("authenticates with a username", async () => {
    const response = await POST(request({ identifier: "Ama-Mensah", password: "Passw0rd" }));

    expect(response.status).toBe(200);
    expect(mocks.prisma.user.findFirst).toHaveBeenCalledWith({
      where: { OR: [{ email: "ama-mensah" }, { username: "ama-mensah" }] },
    });
  });

  it("continues to authenticate with an email address", async () => {
    const response = await POST(request({ email: "Agent@Example.com", password: "Passw0rd" }));

    expect(response.status).toBe(200);
    expect(mocks.prisma.user.findFirst).toHaveBeenCalledWith({
      where: { OR: [{ email: "agent@example.com" }, { username: "agent@example.com" }] },
    });
  });
});
