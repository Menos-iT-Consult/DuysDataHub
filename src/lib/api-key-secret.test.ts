import { afterEach, describe, expect, it } from "vitest";
import { hashApiKey, issueApiKey } from "./api-key-secret";

describe("API key secrets", () => {
  afterEach(() => {
    delete process.env.API_KEY_PEPPER;
  });

  it("issues a prefixed bearer token and stores only a peppered hash", () => {
    process.env.API_KEY_PEPPER = "test-pepper-with-at-least-thirty-two-characters";
    const issued = issueApiKey();
    expect(issued.prefix).toBe(issued.token.slice(0, 12));
    expect(issued.token).not.toContain(issued.hash);
    expect(hashApiKey(issued.token)).toBe(issued.hash);
    expect(hashApiKey(`${issued.token}x`)).not.toBe(issued.hash);
  });
});
