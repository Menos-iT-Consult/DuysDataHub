import { createHmac, timingSafeEqual } from "node:crypto";

export type PaymentRequest = {
  orderRef: string;
  amount: string;
  currency: string;
  payerMsisdn: string;
  returnUrl: string;
};

export type PaymentInstructions = {
  checkoutUrl: string | null;
  reference: string;
  sandbox: boolean;
};

export interface PaymentProvider {
  readonly name: string;
  createPayment(request: PaymentRequest): Promise<PaymentInstructions>;
  confirmPayment(reference: string): Promise<{ status: "paid" | "failed" | "pending"; amount: string; currency: string }>;
  verifyWebhook(rawBody: Buffer, signature: string): boolean;
}

export class MoolreProvider implements PaymentProvider {
  readonly name = "moolre";

  async createPayment(): Promise<PaymentInstructions> {
    throw new Error(
      "Moolre checkout is disabled until the verified Moolre endpoint and request contract are configured.",
    );
  }

  async confirmPayment(): Promise<{ status: "paid" | "failed" | "pending"; amount: string; currency: string }> {
    throw new Error("Moolre status-check contract has not been verified and configured.");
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

export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock";

  async createPayment(request: PaymentRequest): Promise<PaymentInstructions> {
    return {
      checkoutUrl: null,
      reference: request.orderRef,
      sandbox: true,
    };
  }

  async confirmPayment(): Promise<{ status: "paid" | "failed" | "pending"; amount: string; currency: string }> {
    throw new Error("Mock payment status confirmation is not available.");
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
