import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FulfillmentRequest, GigzhubProvider } from "./fulfillment";

const request: FulfillmentRequest = {
  orderRef: "DDH-ORDER123",
  idempotencyKey: "DDH-ORDER123",
  productCode: "MTN-1GB",
  providerProductCode: null,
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
    vi.stubEnv("GIGZHUB_BASE_URL", "https://gigzhub.net/api/v1");
    vi.stubEnv("GIGZHUB_API_KEY", "test-private-key");
    vi.stubEnv("FULFILLMENT_PROVIDER", "");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("resolves the documented offer and submits an idempotent data order", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        success: true,
        offers: [
          { isp: "MTN", type: "Data", offerSlug: "mtn_data_bundle", volumes: [1, 2, 5] },
        ],
      }))
      .mockResolvedValueOnce(jsonResponse({
        success: true,
        orderId: "ORD-000067",
        reference: "ORD-IB22OQws",
        status: "pending",
      }, 201));
    vi.stubGlobal("fetch", fetchMock);

    const result = await new GigzhubProvider().submitOrder(request);

    expect(result).toEqual({ providerRef: "ORD-IB22OQws", status: "pending", pollable: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe("https://gigzhub.net/api/v1/offers");
    const [url, options] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("https://gigzhub.net/api/v1/order/mtn");
    expect(new Headers(options.headers).get("x-api-key")).toBe("test-private-key");
    expect(JSON.parse(String(options.body))).toEqual({
      type: "single",
      volume: "1",
      phone: "233240000000",
      offerSlug: "mtn_data_bundle",
      metadata: { idempotencyKey: "DDH-ORDER123" },
    });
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
    expect(fetchMock.mock.calls[0][0]).toBe("https://gigzhub.net/api/v1/order/status/ORD-IB22OQws");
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
    expect(url).toBe("https://gigzhub.net/api/v1/afa/register");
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
