import { afterEach, describe, expect, it } from "vitest";
import { isSameOrigin } from "./request-security";

describe("same-origin request validation", () => {
  afterEach(() => {
    delete process.env.APP_URL;
  });

  it("allows the current Vercel deployment host even when APP_URL is the production alias", () => {
    process.env.APP_URL = "https://duysdatahub.vercel.app";
    const request = new Request("https://duysdatahub-gkh0zwlnb-duys.vercel.app/api/auth/login", {
      headers: { origin: "https://duysdatahub-gkh0zwlnb-duys.vercel.app" },
    });

    expect(isSameOrigin(request)).toBe(true);
  });

  it("rejects foreign or missing origins", () => {
    const foreign = new Request("https://duysdatahub.vercel.app/api/auth/login", {
      headers: { origin: "https://attacker.example" },
    });
    const missing = new Request("https://duysdatahub.vercel.app/api/auth/login");

    expect(isSameOrigin(foreign)).toBe(false);
    expect(isSameOrigin(missing)).toBe(false);
  });
});
