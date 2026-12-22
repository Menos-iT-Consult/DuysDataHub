import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { MoolreProvider } from "./payment";

describe("Moolre webhook signature verification", () => {
  afterEach(() => {
    delete process.env.MOOLRE_WEBHOOK_SECRET;
  });

  it("verifies the exact raw bytes and rejects tampering", () => {
    process.env.MOOLRE_WEBHOOK_SECRET = "test-secret";
    const body = Buffer.from('{"event_id":"evt-1","status":"P01"}');
    const signature = createHmac("sha256", "test-secret").update(body).digest("hex");
    const provider = new MoolreProvider();
    expect(provider.verifyWebhook(body, signature)).toBe(true);
    expect(provider.verifyWebhook(body, `${signature}zz`)).toBe(false);
    expect(provider.verifyWebhook(Buffer.from(`${body.toString()} `), signature)).toBe(false);
    expect(provider.verifyWebhook(body, "00".repeat(32))).toBe(false);
  });

  it("fails closed if the webhook secret is not configured", () => {
    const provider = new MoolreProvider();
    expect(provider.verifyWebhook(Buffer.from("{}"), "00".repeat(32))).toBe(false);
  });
});
