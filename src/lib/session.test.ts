import { afterEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password";
import { signSession, verifySession } from "./session";

describe("account credentials and signed sessions", () => {
  afterEach(() => {
    delete process.env.SESSION_SECRET;
  });

  it("verifies scrypt password hashes without storing the original password", () => {
    const encoded = hashPassword("correct-horse-battery-staple");
    expect(encoded).not.toContain("correct-horse-battery-staple");
    expect(verifyPassword("correct-horse-battery-staple", encoded)).toBe(true);
    expect(verifyPassword("wrong-password", encoded)).toBe(false);
  });

  it("accepts only valid, unexpired HMAC-signed sessions", () => {
    process.env.SESSION_SECRET = "test-session-secret-with-more-than-thirty-two";
    const expiration = Math.floor(Date.now() / 1000) + 60;
    const token = signSession("user-123", expiration);
    expect(verifySession(token)).toEqual({ userId: "user-123", expiresAt: expiration });
    expect(verifySession(`${token}tampered`)).toBeNull();
    expect(verifySession(signSession("user-123", expiration - 120))).toBeNull();
  });
});
