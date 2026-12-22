import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FulfillmentRequest, GigzhubProvider } from "./fulfillment";

const request: FulfillmentRequest = {
  orderRef: "DDH-ORDER123",
  idempotencyKey: "DDH-ORDER123",
  productCode: "MTN-1GB",
  providerProductCode: "mtn_data_bundle",
  networkSlug: "mtn",
  kind: "data",
  dataAmount: "1 GB",
  recipientMsisdn: "+233240000000",
  afaDetails: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("GigzhubProvider", () => {
  beforeEach(() => {
    vi.stubEnv("GIGZHUB_BASE_URL", "https://www.gigzhub.net/api/v1");
    vi.stubEnv("GIGZHUB_API_KEY", "test-private-key");
    vi.stubEnv("FULFILLMENT_PROVIDER", "");
  });

  it("reads the documented Gigzhub balance using the API key", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({
      success: true,
      balance: 150.5,
      currency: "GHS",
      timestamp: "2026-12-22T17:54:39.584Z",
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(new GigzhubProvider().getBalance()).resolves.toEqual({
      balance: 150.5,
      currency: "GHS",
      timestamp: "2026-12-22T17:54:39.584Z",
    });
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://www.gigzhub.net/api/v1/balance");
    expect(options.method).toBe("GET");
    expect(new Headers(options.headers).get("x-api-key")).toBe("test-private-key");
  });

  it("rejects malformed balance responses instead of displaying a fake balance", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse({
      success: true,
      balance: "150.50",
      currency: "GHS",
      timestamp: "2026-12-22T17:54:39.584Z",
    })));

    await expect(new GigzhubProvider().getBalance()).rejects.toThrow("Gigzhub balance response is invalid.");
  });

  it("reads and validates the documented offer catalog", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({
      success: true,
      offers: [{
        name: "MTN Data Bundle",
        isp: "MTN",
        type: "Data",
        description: "Data offers",
        offerSlug: "mtn_data_bundle",
        volumes: [1, 2, 5],
      }],
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new GigzhubProvider().getOffers()).resolves.toEqual([{
      name: "MTN Data Bundle",
      isp: "MTN",
      type: "Data",
      description: "Data offers",
      offerSlug: "mtn_data_bundle",
      volumes: [1, 2, 5],
    }]);
    expect(fetchMock.mock.calls[0][0]).toBe("https://www.gigzhub.net/api/v1/offers");
  });

  it("checks MTN recipient eligibility with the mapped offer slug", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({
      success: false,
      eligible: false,
      skipped: false,
      message: "Recipient cannot receive this offer.",
      code: "RECIPIENT_NOT_ELIGIBLE",
    }, 422));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new GigzhubProvider().checkBeneficiary("mtn_data_bundle", "0240000000")).resolves.toEqual({
      phone: "233240000000",
      eligible: false,
      skipped: false,
      message: "Recipient cannot receive this offer.",
      code: "RECIPIENT_NOT_ELIGIBLE",
    });
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toEqual({
      phone: "233240000000",
      network: "MTN",
      offerSlug: "mtn_data_bundle",
    });
  });

  it("supports documented bulk eligibility checks", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({
      success: true,
      accepted: [{ phone: "233240000000", eligible: true }],
      rejected: [{ phone: "233550000000", eligible: false, code: "NOT_ELIGIBLE", message: "Not eligible." }],
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new GigzhubProvider().checkBeneficiariesBulk("mtn_data_bundle", ["0240000000", "0550000000"])).resolves.toEqual({
      accepted: ["233240000000"],
      rejected: [{ phone: "233550000000", message: "Not eligible.", code: "NOT_ELIGIBLE" }],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("submits a mapped data order without refreshing the rate-limited offers endpoint", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        success: true,
        orderId: "ORD-000067",
        reference: "ORD-IB22OQws",
        status: "pending",
      }, 201));
    vi.stubGlobal("fetch", fetchMock);

    const result = await new GigzhubProvider().submitOrder(request);

    expect(result).toEqual({ providerRef: "ORD-IB22OQws", status: "pending", pollable: true });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://www.gigzhub.net/api/v1/order/mtn");
    expect(new Headers(options.headers).get("x-api-key")).toBe("test-private-key");
    expect(JSON.parse(String(options.body))).toEqual({
      type: "single",
      volume: "1",
      phone: "233240000000",
      offerSlug: "mtn_data_bundle",
      metadata: { idempotencyKey: "DDH-ORDER123" },
    });
  });

  it("fails safely when a data product has not been mapped", async () => {
    vi.stubGlobal("fetch", vi.fn());
    await expect(new GigzhubProvider().submitOrder({ ...request, providerProductCode: null }))
      .rejects.toThrow("Gigzhub offer is not mapped");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("adds the configured opaque callback URL to data orders", async () => {
    vi.stubEnv("APP_URL", "https://duys.example");
    vi.stubEnv("GIGZHUB_WEBHOOK_TOKEN", "a".repeat(40));
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({
      success: true,
      orderId: "ORD-000067",
      reference: "ORD-IB22OQws",
      status: "pending",
    }, 201));
    vi.stubGlobal("fetch", fetchMock);
    await new GigzhubProvider().submitOrder(request);
    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(body.webhookUrl).toBe(`https://duys.example/api/webhooks/gigzhub/${"a".repeat(40)}`);
  });

  it("maps documented order status responses to terminal failure", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({
      success: true,
      order: { orderId: "ORD-000067", reference: "ORD-IB22OQws", status: "cancelled" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(new GigzhubProvider().checkStatus("ORD-IB22OQws")).resolves.toEqual({
      providerRef: "ORD-IB22OQws",
      status: "failed",
      pollable: true,
    });
    expect(fetchMock.mock.calls[0][0]).toBe("https://www.gigzhub.net/api/v1/order/status/ORD-IB22OQws");
  });

  it("submits AFA registration using the documented MTN fields without assuming status polling", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({
      success: true,
      registrationId: "AFA-000001",
      status: "pending",
    }, 201));
    vi.stubGlobal("fetch", fetchMock);

    const result = await new GigzhubProvider().submitOrder({
      ...request,
      productCode: "MTN-AFA",
      kind: "afa",
      recipientMsisdn: "+233249116309",
      afaDetails: {
        fullName: "Ama Mensah",
        ghanaCardNumber: "GHA-123456789-0",
        location: "Kumasi",
        region: "Ashanti",
        dateOfBirth: "1990-01-02",
        occupation: "Farmer",
      },
    });

    expect(result).toEqual({ providerRef: "AFA-000001", status: "pending", pollable: false });
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://www.gigzhub.net/api/v1/afa/register");
    expect(JSON.parse(String(options.body))).toEqual({
      name: "Ama Mensah",
      phoneNumber: "0249116309",
      idNumber: "GHA-123456789-0",
      location: "Kumasi",
      region: "Ashanti",
      dateOfBirth: "1990-01-02",
      occupation: "Farmer",
    });
  });
});
