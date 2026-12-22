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

export type FulfillmentBalance = {
  balance: number;
  currency: string;
  timestamp: string;
};

export type FulfillmentOffer = {
  name: string;
  isp: string;
  type: string;
  description: string | null;
  offerSlug: string;
  volumes: number[];
};

export type BeneficiaryCheck = {
  phone: string;
  eligible: boolean;
  skipped: boolean;
  message: string;
  code: string | null;
};

export type BulkBeneficiaryCheck = {
  accepted: string[];
  rejected: Array<{ phone: string; message: string; code: string | null }>;
};

export interface FulfillmentProvider {
  readonly name: string;
  getBalance(): Promise<FulfillmentBalance | null>;
  getOffers(): Promise<FulfillmentOffer[] | null>;
  checkBeneficiary(offerSlug: string, phone: string): Promise<BeneficiaryCheck>;
  checkBeneficiariesBulk(offerSlug: string, phones: string[]): Promise<BulkBeneficiaryCheck>;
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

function parseOffers(payload: JsonRecord): FulfillmentOffer[] {
  if (payload.success !== true || !Array.isArray(payload.offers)) {
    throw new Error("Gigzhub offers response is invalid.");
  }
  return payload.offers.map((value) => {
    if (
      !isRecord(value) ||
      typeof value.name !== "string" ||
      typeof value.isp !== "string" ||
      typeof value.type !== "string" ||
      typeof value.offerSlug !== "string" ||
      !Array.isArray(value.volumes) ||
      !value.volumes.every((volume) => typeof volume === "number" && Number.isFinite(volume) && volume >= 0) ||
      (value.description !== undefined && typeof value.description !== "string")
    ) {
      throw new Error("Gigzhub offers response is invalid.");
    }
    const volumes: number[] = [];
    for (const volume of value.volumes) {
      if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0) {
        throw new Error("Gigzhub offers response is invalid.");
      }
      volumes.push(volume);
    }
    return {
      name: value.name,
      isp: value.isp,
      type: value.type,
      description: typeof value.description === "string" ? value.description : null,
      offerSlug: value.offerSlug,
      volumes,
    };
  });
}

function parseBeneficiaryCheck(payload: JsonRecord, phone: string): BeneficiaryCheck {
  if (
    (payload.success !== true && !(payload.success === false && payload.eligible === false)) ||
    typeof payload.eligible !== "boolean" ||
    (payload.skipped !== undefined && typeof payload.skipped !== "boolean")
  ) {
    throw new Error("Gigzhub beneficiary check response is invalid.");
  }
  return {
    phone,
    eligible: payload.eligible,
    skipped: payload.skipped === true,
    message: typeof payload.message === "string" ? payload.message : "",
    code: typeof payload.code === "string" ? payload.code : null,
  };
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
    const baseUrl = process.env.GIGZHUB_BASE_URL || "https://www.gigzhub.net/api/v1";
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

  private async request(
    path: string,
    init?: RequestInit,
    options: { allowUnprocessableEntity?: boolean } = {},
  ): Promise<JsonRecord> {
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
    const validUnprocessableEntity = options.allowUnprocessableEntity && response.status === 422;
    if ((!response.ok && !validUnprocessableEntity) || (!validUnprocessableEntity && isRecord(payload) && payload.success === false)) {
      throw new Error(`Gigzhub request failed (${response.status}).`);
    }
    if (!isRecord(payload)) throw new Error("Gigzhub returned an invalid response.");
    return payload;
  }

  async getBalance(): Promise<FulfillmentBalance> {
    const payload = await this.request("/balance", { method: "GET", cache: "no-store" });
    if (
      payload.success !== true ||
      typeof payload.balance !== "number" ||
      !Number.isFinite(payload.balance) ||
      payload.balance < 0 ||
      typeof payload.currency !== "string" ||
      !payload.currency.trim() ||
      typeof payload.timestamp !== "string" ||
      !Number.isFinite(Date.parse(payload.timestamp))
    ) {
      throw new Error("Gigzhub balance response is invalid.");
    }
    return {
      balance: payload.balance,
      currency: payload.currency,
      timestamp: payload.timestamp,
    };
  }

  async getOffers(): Promise<FulfillmentOffer[]> {
    return parseOffers(await this.request("/offers", { method: "GET", cache: "no-store" }));
  }

  async checkBeneficiary(offerSlug: string, phone: string): Promise<BeneficiaryCheck> {
    const payload = await this.request("/beneficiary-check", {
      method: "POST",
      body: JSON.stringify({
        phone: normalizedPhone(phone),
        network: "MTN",
        offerSlug,
      }),
    }, { allowUnprocessableEntity: true });
    return parseBeneficiaryCheck(payload, normalizedPhone(phone));
  }

  async checkBeneficiariesBulk(offerSlug: string, phones: string[]): Promise<BulkBeneficiaryCheck> {
    const payload = await this.request("/beneficiary-check/bulk", {
      method: "POST",
      body: JSON.stringify({
        phones: phones.map(normalizedPhone),
        network: "MTN",
        offerSlug,
      }),
    });
    if (
      payload.success !== true ||
      !Array.isArray(payload.accepted) ||
      !Array.isArray(payload.rejected)
    ) {
      throw new Error("Gigzhub bulk beneficiary check response is invalid.");
    }
    const accepted = payload.accepted.map((entry) => {
      if (!isRecord(entry) || typeof entry.phone !== "string" || entry.eligible !== true) {
        throw new Error("Gigzhub bulk beneficiary check response is invalid.");
      }
      return entry.phone;
    });
    const rejected = payload.rejected.map((entry) => {
      if (
        !isRecord(entry) ||
        typeof entry.phone !== "string" ||
        entry.eligible !== false ||
        typeof entry.message !== "string"
      ) {
        throw new Error("Gigzhub bulk beneficiary check response is invalid.");
      }
      return {
        phone: entry.phone,
        message: entry.message,
        code: typeof entry.code === "string" ? entry.code : null,
      };
    });
    return { accepted, rejected };
  }

  private async resolveOffer(request: FulfillmentRequest): Promise<string> {
    if (request.providerProductCode) return request.providerProductCode;
    throw new Error(`Gigzhub offer is not mapped for ${request.productCode}; configure its provider offer slug.`);
  }

  private callbackUrl(): string | null {
    const token = process.env.GIGZHUB_WEBHOOK_TOKEN;
    if (!token) return null;
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
      throw new Error("GIGZHUB_WEBHOOK_TOKEN must be 32-128 URL-safe characters.");
    }
    const appUrl = process.env.APP_URL;
    if (!appUrl) throw new Error("APP_URL is required when Gigzhub callbacks are enabled.");
    let url: URL;
    try {
      url = new URL(appUrl);
    } catch {
      throw new Error("APP_URL must be a valid HTTPS URL when Gigzhub callbacks are enabled.");
    }
    if (url.protocol !== "https:") {
      throw new Error("APP_URL must use HTTPS when Gigzhub callbacks are enabled.");
    }
    url.pathname = `/api/webhooks/gigzhub/${token}`;
    url.search = "";
    url.hash = "";
    return url.toString();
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
    const webhookUrl = this.callbackUrl();
    const payload = await this.request(`/order/${encodeURIComponent(network)}`, {
      method: "POST",
      body: JSON.stringify({
        type: "single",
        volume: String(dataVolume(request.dataAmount)),
        phone: normalizedPhone(request.recipientMsisdn ?? ""),
        offerSlug,
        ...(webhookUrl ? { webhookUrl } : {}),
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

  async getBalance(): Promise<null> {
    return null;
  }

  async getOffers(): Promise<null> {
    return null;
  }

  async checkBeneficiary(_offerSlug: string, phone: string): Promise<BeneficiaryCheck> {
    return { phone, eligible: true, skipped: true, message: "Mock fulfillment does not perform recipient checks.", code: null };
  }

  async checkBeneficiariesBulk(_offerSlug: string, phones: string[]): Promise<BulkBeneficiaryCheck> {
    return { accepted: phones, rejected: [] };
  }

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
