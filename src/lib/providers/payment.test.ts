import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MoolreProvider } from "./payment";

const credentials = {
  MOOLRE_API_USER: "user",
  MOOLRE_PUBLIC_KEY: "public-key",
  MOOLRE_ACCOUNT_NUMBER: "account-1",
  MOOLRE_WEBHOOK_SECRET: "test-secret",
};

function response(code: string, data: unknown = "all") {
  return new Response(JSON.stringify({ status: 1, code, message: null, data }), { status: 200 });
}

describe("Moolre provider", () => {
  afterEach(() => {
    for (const name of Object.keys(credentials)) delete process.env[name];
    delete process.env.MOOLRE_API_KEY;
    delete process.env.MOOLRE_BASE_URL;
    vi.unstubAllGlobals();
  });

  it("uses the documented OTP sequence and idempotency only for the payment prompt", async () => {
    Object.assign(process.env, credentials);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response("TP14"))
      .mockResolvedValueOnce(response("TP17"))
      .mockResolvedValueOnce(response("TR099"));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new MoolreProvider();
    const request = {
      orderRef: "DDH-order-1",
      amount: "3.50",
      currency: "GHS",
      payerMsisdn: "0240000000",
      channel: "MTN" as const,
    };

    expect((await provider.createPayment(request)).otpRequired).toBe(true);
    expect((await provider.createPayment({ ...request, otpCode: "123456" })).otpVerified).toBe(true);
    expect((await provider.createPayment({ ...request, otpVerified: true })).promptSent).toBe(true);

    const calls = fetchMock.mock.calls;
    expect(calls).toHaveLength(3);
    expect((calls[0][1]?.headers as Record<string, string>)["Idempotency-Key"]).toBeUndefined();
    expect(JSON.parse(String(calls[1][1]?.body))).toMatchObject({ otpcode: "123456" });
    expect((calls[1][1]?.headers as Record<string, string>)["Idempotency-Key"]).toBeUndefined();
    expect((calls[2][1]?.headers as Record<string, string>)["Idempotency-Key"]).toBe("DDH-order-1");
    expect(JSON.parse(String(calls[2][1]?.body))).not.toHaveProperty("otpcode");
  });

  it("normalizes the amount returned by the Moolre status endpoint", async () => {
    Object.assign(process.env, credentials);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response("SS01", {
      txstatus: 1,
      amount: "1",
      accountnumber: "account-1",
    })));
    await expect(new MoolreProvider().confirmPayment("DDH-order-1")).resolves.toEqual({
      status: "paid",
      amount: "1.00",
      currency: "GHS",
    });
  });

  it("uses the private key and stable idempotency reference for an approved payout", async () => {
    Object.assign(process.env, credentials, { MOOLRE_API_KEY: "private-key" });
    const fetchMock = vi.fn().mockResolvedValue(response("OBGH01", {
      txstatus: 1,
      transactionid: "tx-1",
      fee: "0.05",
      externalref: "WDR-123",
      amount: "20.00",
      receiver: "0240000000",
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await new MoolreProvider().createPayout({
      amount: "20.00",
      receiver: "0240000000",
      channel: "MTN",
      externalRef: "WDR-123",
    });

    expect(result).toMatchObject({ status: "paid", transactionId: "tx-1", fee: "0.05" });
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect((options.headers as Record<string, string>)["X-API-KEY"]).toBe("private-key");
    expect((options.headers as Record<string, string>)["Idempotency-Key"]).toBe("WDR-123");
  });

  it("verifies the raw body signature and rejects stale timestamps and tampering", () => {
    process.env.MOOLRE_WEBHOOK_SECRET = credentials.MOOLRE_WEBHOOK_SECRET;
    const body = Buffer.from('{"event_id":"evt-1","code":"P01"}');
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", credentials.MOOLRE_WEBHOOK_SECRET)
      .update(`${timestamp}.`)
      .update(body)
      .digest("hex");
    const provider = new MoolreProvider();

    expect(provider.verifyWebhook(body, `t=${timestamp},v1=${signature}`)).toBe(true);
    expect(provider.verifyWebhook(Buffer.from(`${body.toString()} `), `t=${timestamp},v1=${signature}`)).toBe(false);
    expect(provider.verifyWebhook(body, `t=${Number(timestamp) - 600},v1=${signature}`)).toBe(false);
    expect(provider.verifyWebhook(body, `t=${timestamp},v1=${"00".repeat(32)}`)).toBe(false);
  });

  it("fails closed if the webhook secret is not configured", () => {
    const provider = new MoolreProvider();
    expect(provider.verifyWebhook(Buffer.from("{}"), "t=1,v1=00")).toBe(false);
  });
});
