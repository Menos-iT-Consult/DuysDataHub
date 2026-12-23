import { describe, expect, it } from "vitest";
import { normalizeGhanaPhoneNumber } from "./ghana-phone";

describe("normalizeGhanaPhoneNumber", () => {
  it("normalizes local and international Ghanaian mobile numbers", () => {
    expect(normalizeGhanaPhoneNumber("024 123 4567")).toBe("233241234567");
    expect(normalizeGhanaPhoneNumber("+233 (24) 123-4567")).toBe("233241234567");
    expect(normalizeGhanaPhoneNumber("233241234567")).toBe("233241234567");
  });

  it("allows an empty value to clear support and rejects invalid input", () => {
    expect(normalizeGhanaPhoneNumber("  ")).toBeNull();
    expect(normalizeGhanaPhoneNumber("+0241234567")).toBeUndefined();
    expect(normalizeGhanaPhoneNumber("support 0241234567")).toBeUndefined();
    expect(normalizeGhanaPhoneNumber("123")).toBeUndefined();
  });
});
