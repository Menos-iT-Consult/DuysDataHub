import { describe, expect, it } from "vitest";
import { meetsStorePriceFloor, resellerBasePrice, suggestedStoreSlug } from "./storefront";

describe("reseller storefront pricing", () => {
  const product = {
    retailPrice: "12.00",
    tierPrices: [{ role: "agent", price: "9.50" }],
  };

  it("uses the admin-set agent tier as the reseller price floor", () => {
    expect(resellerBasePrice(product)).toBe(9.5);
    expect(meetsStorePriceFloor(9.5, product)).toBe(true);
    expect(meetsStorePriceFloor(11, product)).toBe(true);
    expect(meetsStorePriceFloor(9.49, product)).toBe(false);
    expect(meetsStorePriceFloor(Number.NaN, product)).toBe(false);
  });

  it("falls back to the admin retail price when no agent tier is configured", () => {
    expect(resellerBasePrice({ retailPrice: "12.00" })).toBe(12);
  });
});

it("suggests a unique slug without exposing the email address", () => {
  expect(suggestedStoreSlug("Ama Mensah", "ama@example.com", "user-abcdef"))
    .toBe("ama-mensah-abcdef");
});
