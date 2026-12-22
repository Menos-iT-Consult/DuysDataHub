export type FulfillmentRequest = {
  orderRef: string;
  idempotencyKey: string;
  productCode: string;
  recipientMsisdn: string | null;
  afaDetails: unknown;
};

export type FulfillmentResult = {
  providerRef: string;
  status: "pending" | "delivered";
};

export interface FulfillmentProvider {
  readonly name: string;
  submitOrder(request: FulfillmentRequest): Promise<FulfillmentResult>;
  checkStatus(providerRef: string): Promise<FulfillmentResult>;
}

export class GigzhubProvider implements FulfillmentProvider {
  readonly name = "gigzhub";

  async submitOrder(): Promise<FulfillmentResult> {
    if (!process.env.GIGZHUB_BASE_URL || !process.env.GIGZHUB_API_KEY) {
      throw new Error("Gigzhub is not configured.");
    }
    throw new Error(
      "Gigzhub dispatch is disabled until its verified endpoint, authentication, and payload contract are supplied.",
    );
  }

  async checkStatus(): Promise<FulfillmentResult> {
    if (!process.env.GIGZHUB_BASE_URL || !process.env.GIGZHUB_API_KEY) {
      throw new Error("Gigzhub is not configured.");
    }
    throw new Error("Gigzhub status endpoint contract has not been verified and configured.");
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
