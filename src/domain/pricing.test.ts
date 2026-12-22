import { describe, expect, it } from "vitest";
import { priceFor } from "./pricing";

describe("priceFor", () => {
  it("uses a tier override and falls back to retail price", () => {
    const product = {
      retailPrice: "12.50",
      tierPrices: [{ role: "agent", price: "11.25" }],
    };
    expect(priceFor(product, "agent")).toBe(11.25);
    expect(priceFor(product, "b2b")).toBe(12.5);
  });

  it("rejects invalid prices instead of producing success-shaped totals", () => {
    expect(() => priceFor({ retailPrice: "not-a-price" })).toThrow("Product price is invalid");
  });
});
