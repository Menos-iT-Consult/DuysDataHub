export type FulfillmentRequest = {
  orderRef: string;
  idempotencyKey: string;
  productCode: string;
  providerProductCode: string | null;
  networkSlug: string;
  kind: "data" | "afa";
  dataAmount: string | null;
  recipientMsisdn: string | null;
  afaDetails: unknown;
};

export type FulfillmentResult = {
  providerRef: string;
  status: "pending" | "delivered" | "failed";
  pollable?: boolean;
};

export interface FulfillmentProvider {
  readonly name: string;
  submitOrder(request: FulfillmentRequest): Promise<FulfillmentResult>;
  checkStatus(providerRef: string): Promise<FulfillmentResult>;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeNetwork(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function networkPath(slug: string): string {
  const network = normalizeNetwork(slug);
  if (network === "mtn" || network === "telecel" || network === "airteltigo") return network;
  throw new Error("Gigzhub does not document fulfillment for this network.");
}

function normalizedPhone(phone: string): string {
  if (phone.startsWith("+233")) return phone.slice(1);
  if (phone.startsWith("0")) return `233${phone.slice(1)}`;
  return phone;
}

function localPhone(phone: string): string {
  if (phone.startsWith("+233")) return `0${phone.slice(4)}`;
  if (phone.startsWith("233")) return `0${phone.slice(3)}`;
  return phone;
}

function dataVolume(dataAmount: string | null): number {
  const match = dataAmount?.trim().match(/^(\d+(?:\.\d+)?)\s*GB$/i);
  if (!match) throw new Error("Gigzhub requires a data product volume in GB.");
  return Number(match[1]);
}

function offerVolumes(offer: JsonRecord): number[] {
  if (!Array.isArray(offer.volumes)) return [];
  return offer.volumes.flatMap((volume) => {
    if (typeof volume === "number" && Number.isFinite(volume)) return [volume];
    if (typeof volume === "string") {
      const match = volume.trim().match(/^(\d+(?:\.\d+)?)\s*GB?$/i);
      return match ? [Number(match[1])] : [];
    }
    return [];
  });
}

function providerStatus(value: unknown): FulfillmentResult["status"] {
  if (typeof value !== "string") return "pending";
  const status = value.toLowerCase();
  if (status === "delivered" || status === "completed" || status === "success") return "delivered";
  if (status === "failed" || status === "cancelled" || status === "canceled" || status === "rejected") {
    return "failed";
  }
  return "pending";
}

export class GigzhubProvider implements FulfillmentProvider {
  readonly name = "gigzhub";

  private get configuration() {
    const baseUrl = process.env.GIGZHUB_BASE_URL || "https://gigzhub.net/api/v1";
    const apiKey = process.env.GIGZHUB_API_KEY;
    let url: URL;
    try {
      url = new URL(baseUrl);
    } catch {
      throw new Error("GIGZHUB_BASE_URL must be a valid HTTPS URL.");
    }
    if (url.protocol !== "https:") throw new Error("GIGZHUB_BASE_URL must use HTTPS.");
    if (!apiKey) throw new Error("GIGZHUB_API_KEY is required for live fulfillment.");
    return { baseUrl: url.toString().replace(/\/+$/, ""), apiKey };
  }

  private async request(path: string, init?: RequestInit): Promise<JsonRecord> {
    const { baseUrl, apiKey } = this.configuration;
    const headers = new Headers(init?.headers);
    headers.set("accept", "application/json");
    headers.set("content-type", "application/json");
    headers.set("x-api-key", apiKey);
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(15_000),
    });

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new Error(`Gigzhub returned an invalid response (${response.status}).`);
    }
    if (!response.ok || (isRecord(payload) && payload.success === false)) {
      throw new Error(`Gigzhub request failed (${response.status}).`);
    }
    if (!isRecord(payload)) throw new Error("Gigzhub returned an invalid response.");
    return payload;
  }

  private async resolveOffer(request: FulfillmentRequest): Promise<string> {
    if (request.providerProductCode) return request.providerProductCode;

    const payload = await this.request("/offers", { method: "GET" });
    if (!Array.isArray(payload.offers)) throw new Error("Gigzhub offers response is invalid.");

    const network = normalizeNetwork(request.networkSlug);
    const volume = dataVolume(request.dataAmount);
    const matches = payload.offers.filter((value): value is JsonRecord => {
      if (!isRecord(value) || typeof value.offerSlug !== "string" || typeof value.isp !== "string") return false;
      const type = typeof value.type === "string" ? value.type.toLowerCase() : "";
      return normalizeNetwork(value.isp) === network &&
        type.includes("data") &&
        offerVolumes(value).includes(volume);
    });
    const slugs = [...new Set(matches
      .map((offer) => offer.offerSlug)
      .filter((slug): slug is string => typeof slug === "string"))];
    if (slugs.length !== 1) {
      throw new Error(`Gigzhub has no unique offer for ${request.productCode}; configure its provider offer slug.`);
    }
    return slugs[0];
  }

  async submitOrder(request: FulfillmentRequest): Promise<FulfillmentResult> {
    if (request.kind === "afa") {
      if (request.networkSlug !== "mtn") {
        throw new Error("Gigzhub AFA registration is documented for MTN numbers only.");
      }
      if (!isRecord(request.afaDetails)) throw new Error("AFA registration details are missing.");
      const details = request.afaDetails;
      const requiredFields = ["fullName", "ghanaCardNumber", "location", "region", "dateOfBirth", "occupation"];
      if (requiredFields.some((field) => typeof details[field] !== "string")) {
        throw new Error("AFA registration details are incomplete.");
      }
      const payload = await this.request("/afa/register", {
        method: "POST",
        body: JSON.stringify({
          name: details.fullName,
          phoneNumber: localPhone(request.recipientMsisdn ?? ""),
          idNumber: details.ghanaCardNumber,
          location: details.location,
          region: details.region,
          dateOfBirth: details.dateOfBirth,
          occupation: details.occupation,
        }),
      });
      if (typeof payload.registrationId !== "string") {
        throw new Error("Gigzhub AFA response is missing its registration ID.");
      }
      return {
        providerRef: payload.registrationId,
        status: providerStatus(payload.status),
        pollable: false,
      };
    }

    const network = networkPath(request.networkSlug);
    const offerSlug = await this.resolveOffer(request);
    const payload = await this.request(`/order/${encodeURIComponent(network)}`, {
      method: "POST",
      body: JSON.stringify({
        type: "single",
        volume: String(dataVolume(request.dataAmount)),
        phone: normalizedPhone(request.recipientMsisdn ?? ""),
        offerSlug,
        metadata: { idempotencyKey: request.idempotencyKey },
      }),
    });
    const providerRef = typeof payload.reference === "string"
      ? payload.reference
      : typeof payload.orderId === "string" ? payload.orderId : null;
    if (!providerRef) throw new Error("Gigzhub order response is missing its reference.");
    return { providerRef, status: providerStatus(payload.status), pollable: true };
  }

  async checkStatus(providerRef: string): Promise<FulfillmentResult> {
    const payload = await this.request(`/order/status/${encodeURIComponent(providerRef)}`, { method: "GET" });
    const order = isRecord(payload.order) ? payload.order : payload;
    const reference = typeof order.reference === "string"
      ? order.reference
      : typeof order.orderId === "string" ? order.orderId : providerRef;
    return { providerRef: reference, status: providerStatus(order.status), pollable: true };
  }
}

export class MockFulfillmentProvider implements FulfillmentProvider {
  readonly name = "mock";

  async submitOrder(request: FulfillmentRequest): Promise<FulfillmentResult> {
    return { providerRef: `mock-${request.orderRef}`, status: "delivered" };
  }

  async checkStatus(providerRef: string): Promise<FulfillmentResult> {
    return { providerRef, status: "delivered" };
  }
}

export function getFulfillmentProvider(): FulfillmentProvider {
  return process.env.FULFILLMENT_PROVIDER === "mock"
    ? new MockFulfillmentProvider()
    : new GigzhubProvider();
}
