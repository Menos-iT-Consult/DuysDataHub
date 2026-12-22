import { describe, expect, it } from "vitest";
import { apiOrderInputSchema, orderInputSchema } from "./validation";

describe("order validation", () => {
  it("requires explicit acceptance of the non-refundable policy", () => {
    const order = { productCode: "MTN-1GB", recipientMsisdn: "0240000000" };
    expect(orderInputSchema.safeParse({ ...order, acceptNonRefundable: false }).success).toBe(false);
    expect(orderInputSchema.safeParse({ ...order, acceptNonRefundable: true }).success).toBe(true);
  });

  it("validates AFA fields and API recipient details", () => {
    expect(orderInputSchema.safeParse({
      productCode: "MTN-AFA",
      recipientMsisdn: "0240000000",
      afaDetails: {
        fullName: "Ama Mensah",
        ghanaCardNumber: "GHA-123456789-0",
        dateOfBirth: "1990-01-02",
        location: "Kumasi",
        region: "Ashanti",
        occupation: "Farmer",
      },
      acceptNonRefundable: true,
    }).success).toBe(true);
    expect(apiOrderInputSchema.safeParse({
      productCode: "MTN-1GB",
      recipientMsisdn: "123",
      acceptNonRefundable: true,
    }).success).toBe(false);
  });
});
