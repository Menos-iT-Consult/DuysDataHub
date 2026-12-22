import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export type PaymentRequest = {
  orderRef: string;
  amount: string;
  currency: string;
  payerMsisdn: string;
  channel: "MTN" | "TELECEL" | "AT";
  otpCode?: string;
  otpVerified?: boolean;
};

export type PaymentInstructions = {
  checkoutUrl: string | null;
  reference: string;
  sandbox: boolean;
  otpRequired?: boolean;
  otpVerified?: boolean;
  promptSent?: boolean;
  uncertain?: boolean;
};

export type MoolreChannel = "MTN" | "TELECEL" | "AT";
export type TransferStatus = "paid" | "failed" | "pending";
export type TransferResult = {
  status: TransferStatus;
  transactionId: string | null;
  fee: string;
  code: string;
  message: string;
};

export interface PaymentProvider {
  readonly name: string;
  createPayment(request: PaymentRequest): Promise<PaymentInstructions>;
  confirmPayment(reference: string): Promise<{ status: TransferStatus; amount: string; currency: string }>;
  validateRecipient(receiver: string, channel: MoolreChannel): Promise<string>;
  createPayout(input: {
    amount: string;
    receiver: string;
    channel: MoolreChannel;
    externalRef: string;
  }): Promise<TransferResult>;
  confirmPayout(reference: string, expected?: { amount: string; receiver: string }): Promise<TransferResult>;
  verifyWebhook(rawBody: Buffer, signature: string): boolean;
}

const moolreEnvelopeSchema = z.object({
  status: z.union([z.number(), z.string()]),
  code: z.string(),
  message: z.union([z.string(), z.array(z.string())]).nullable().optional(),
  data: z.unknown().optional(),
}).passthrough();

const paymentStatusDataSchema = z.object({
  txstatus: z.union([z.number(), z.string()]),
  amount: z.union([z.string(), z.number()]).optional(),
  transactionid: z.union([z.string(), z.number()]).nullable().optional(),
  accountnumber: z.string().optional(),
});

const payoutDataSchema = z.object({
  txstatus: z.union([z.number(), z.string()]).optional(),
  amount: z.union([z.string(), z.number()]).optional(),
  fee: z.union([z.string(), z.number()]).optional(),
  transactionid: z.union([z.string(), z.number()]).nullable().optional(),
  receivername: z.string().optional(),
  externalref: z.string().optional(),
  receiver: z.string().optional(),
  payee: z.string().optional(),
});

const unknownOutcomeCodes = new Set([
  "PY01", "PY02", "TR01", "TR02", "TP11", "TP18", "APY10", "APY16", "ASL06", "IS30", "SYS500",
]);

export class MoolreConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoolreConfigurationError";
  }
}

function messageOf(value: string | string[] | null | undefined): string {
  if (Array.isArray(value)) return value.join(" ");
  return value ?? "Moolre could not complete the request.";
}

function toTransferStatus(txStatus: number): TransferStatus {
  if (txStatus === 1) return "paid";
  if (txStatus === 2) return "failed";
  return "pending";
}

function formatAmount(value: string | number | undefined): string {
  if (value === undefined) return "";
  if (typeof value === "string" && !/^\d+(?:\.\d+)?$/.test(value.trim())) return "";
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toFixed(2) : "";
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new MoolreConfigurationError(`${name} is required for live Moolre payments.`);
  return value;
}

export class MoolreProvider implements PaymentProvider {
  readonly name = "moolre";

  private get baseUrl(): string {
    const value = process.env.MOOLRE_BASE_URL?.trim() || "https://api.moolre.com";
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new MoolreConfigurationError("MOOLRE_BASE_URL must be a valid HTTPS URL.");
    }
    if (url.protocol !== "https:" || url.username || url.password) {
      throw new MoolreConfigurationError("MOOLRE_BASE_URL must be a valid HTTPS URL.");
    }
    return url.toString().replace(/\/$/, "");
  }

  private async post(
    path: string,
    body: Record<string, unknown>,
    keyType: "public" | "private",
    idempotencyKey?: string,
  ) {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "X-API-USER": requiredEnv("MOOLRE_API_USER"),
      "X-Moolre-Http-Status": "strict",
    };
    headers[keyType === "public" ? "X-API-PUBKEY" : "X-API-KEY"] =
      requiredEnv(keyType === "public" ? "MOOLRE_PUBLIC_KEY" : "MOOLRE_API_KEY");
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

    const response = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const raw: unknown = await response.json().catch(() => null);
    const parsed = moolreEnvelopeSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Moolre returned an invalid response (HTTP ${response.status}).`);
    }
    return { ...parsed.data, httpOk: response.ok };
  }

  async createPayment(request: PaymentRequest): Promise<PaymentInstructions> {
    const body = {
      type: 1,
      channel: request.channel,
      currency: request.currency,
      payer: request.payerMsisdn,
      amount: request.amount,
      externalref: request.orderRef,
      accountnumber: requiredEnv("MOOLRE_ACCOUNT_NUMBER"),
      ...(request.otpCode ? { otpcode: request.otpCode } : {}),
    };
    const result = await this.post(
      "/open/transact/payment",
      body,
      "public",
      request.otpVerified ? request.orderRef : undefined,
    );

    if (result.code === "TP14") {
      return { checkoutUrl: null, reference: request.orderRef, sandbox: false, otpRequired: true };
    }
    if (result.code === "TP17") {
      return { checkoutUrl: null, reference: request.orderRef, sandbox: false, otpVerified: true };
    }
    if (result.code === "TR099") {
      return { checkoutUrl: null, reference: request.orderRef, sandbox: false, promptSent: true };
    }
    if (result.code === "TP13" || result.code === "TP18" || unknownOutcomeCodes.has(result.code)) {
      return { checkoutUrl: null, reference: request.orderRef, sandbox: false, promptSent: true, uncertain: true };
    }

    throw new Error(messageOf(result.message));
  }

  async confirmPayment(reference: string): Promise<{ status: TransferStatus; amount: string; currency: string }> {
    const result = await this.post("/open/transact/status", {
      type: 1,
      idtype: 1,
      id: reference,
      accountnumber: requiredEnv("MOOLRE_ACCOUNT_NUMBER"),
    }, "public");
    const data = paymentStatusDataSchema.safeParse(result.data);
    if (!data.success) {
      throw new Error(`Moolre payment status response was invalid (${result.code}).`);
    }
    const expectedAccount = process.env.MOOLRE_ACCOUNT_NUMBER?.trim();
    if (expectedAccount && data.data.accountnumber !== expectedAccount) {
      throw new Error("Moolre payment status returned a different wallet account.");
    }
    return {
      status: toTransferStatus(Number(data.data.txstatus)),
      amount: formatAmount(data.data.amount),
      currency: "GHS",
    };
  }

  async validateRecipient(receiver: string, channel: MoolreChannel): Promise<string> {
    const result = await this.post("/open/transact/validate", {
      type: 1,
      receiver,
      channel,
      currency: "GHS",
      accountnumber: requiredEnv("MOOLRE_ACCOUNT_NUMBER"),
    }, "public");
    if (result.code !== "AVD01" || typeof result.data !== "string" || !result.data.trim()) {
      throw new Error(messageOf(result.message));
    }
    return result.data.trim();
  }

  async createPayout(input: {
    amount: string;
    receiver: string;
    channel: MoolreChannel;
    externalRef: string;
  }): Promise<TransferResult> {
    const result = await this.post("/open/transact/transfer", {
      type: 1,
      channel: input.channel,
      currency: "GHS",
      amount: input.amount,
      receiver: input.receiver,
      externalref: input.externalRef,
      accountnumber: requiredEnv("MOOLRE_ACCOUNT_NUMBER"),
    }, "private", input.externalRef);
    return this.transferResult(result, {
      externalRef: input.externalRef,
      amount: input.amount,
      receiver: input.receiver,
    });
  }

  async confirmPayout(
    reference: string,
    expected?: { amount: string; receiver: string },
  ): Promise<TransferResult> {
    const result = await this.post("/open/transact/status", {
      type: 1,
      idtype: 1,
      id: reference,
      accountnumber: requiredEnv("MOOLRE_ACCOUNT_NUMBER"),
    }, process.env.MOOLRE_PUBLIC_KEY?.trim() ? "public" : "private");
    return this.transferResult(result, { externalRef: reference, ...expected });
  }

  private transferResult(result: {
    code: string;
    message?: string | string[] | null;
    data?: unknown;
    httpOk: boolean;
  }, expected?: { externalRef: string; amount?: string; receiver?: string }): TransferResult {
    const parsedData = payoutDataSchema.safeParse(result.data);
    const data = parsedData.success ? parsedData.data : undefined;
    const fee = data?.fee === undefined ? "0.00" : formatAmount(data.fee);
    if (!fee) throw new Error(`Moolre payout fee response was invalid (${result.code}).`);
    const explicitStatus = data?.txstatus === undefined ? undefined : Number(data.txstatus);
    const status: TransferStatus = explicitStatus !== undefined
      ? toTransferStatus(explicitStatus)
      : unknownOutcomeCodes.has(result.code) || result.code === "SS07"
        ? "pending"
        : result.httpOk && ["OBGH01", "OTGH01", "OBNG01", "GHQ03", "OM03", "SS01"].includes(result.code)
          ? "paid"
          : "failed";
    if (expected?.externalRef && data?.externalref &&
      data.externalref.toLowerCase() !== expected.externalRef.toLowerCase()) {
      throw new Error("Moolre payout response reference did not match the withdrawal.");
    }
    if (status === "paid") {
      if (expected?.externalRef && data?.externalref?.toLowerCase() !== expected.externalRef.toLowerCase()) {
        throw new Error("Moolre payout response did not contain the expected reference.");
      }
      if (expected?.amount && formatAmount(data?.amount) !== formatAmount(expected.amount)) {
        throw new Error("Moolre payout amount did not match the withdrawal.");
      }
      const actualReceiver = data?.receiver ?? data?.payee;
      if (expected?.receiver && actualReceiver && actualReceiver !== expected.receiver) {
        throw new Error("Moolre payout recipient did not match the withdrawal.");
      }
    }
    return {
      status,
      transactionId: data?.transactionid == null ? null : String(data.transactionid),
      fee,
      code: result.code,
      message: messageOf(result.message),
    };
  }

  verifyWebhook(rawBody: Buffer, signature: string): boolean {
    const secret = process.env.MOOLRE_WEBHOOK_SECRET;
    if (!secret) return false;
    const parts = Object.fromEntries(
      signature.split(",").map((part) => part.trim().split("=", 2)),
    );
    const timestamp = parts.t;
    const received = parts.v1?.toLowerCase();
    if (!timestamp || !/^\d{1,12}$/.test(timestamp) || !received || !/^[a-f0-9]{64}$/.test(received)) {
      return false;
    }
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
    const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest();
    const provided = Buffer.from(received, "hex");
    return provided.length === expected.length && timingSafeEqual(provided, expected);
  }
}

export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock";

  async createPayment(request: PaymentRequest): Promise<PaymentInstructions> {
    return {
      checkoutUrl: null,
      reference: request.orderRef,
      sandbox: true,
    };
  }

  async confirmPayment(): Promise<{ status: TransferStatus; amount: string; currency: string }> {
    throw new Error("Mock payment status confirmation is not available.");
  }

  async validateRecipient(): Promise<string> {
    throw new Error("Moolre payouts are unavailable when PAYMENT_PROVIDER=mock.");
  }

  async createPayout(): Promise<TransferResult> {
    throw new Error("Moolre payouts are unavailable when PAYMENT_PROVIDER=mock.");
  }

  async confirmPayout(): Promise<TransferResult> {
    throw new Error("Moolre payouts are unavailable when PAYMENT_PROVIDER=mock.");
  }

  verifyWebhook(rawBody: Buffer, signature: string): boolean {
    const secret = process.env.MOOLRE_WEBHOOK_SECRET;
    if (!secret) return false;
    const received = signature.replace(/^sha256=/i, "").trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(received)) return false;
    const expected = createHmac("sha256", secret).update(rawBody).digest();
    const provided = Buffer.from(received, "hex");
    return provided.length === expected.length && timingSafeEqual(provided, expected);
  }
}

export function getPaymentProvider(): PaymentProvider {
  return process.env.PAYMENT_PROVIDER === "mock"
    ? new MockPaymentProvider()
    : new MoolreProvider();
}
