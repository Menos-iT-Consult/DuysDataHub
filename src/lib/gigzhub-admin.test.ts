import { describe, expect, it } from "vitest";
import { isValidGigzhubProductMapping } from "./gigzhub-admin";

const offers = [
  {
    name: "MTN Data Bundle",
    isp: "MTN",
    type: "Data",
    description: null,
    offerSlug: "mtn-data",
    volumes: [1, 2, 5],
  },
  {
    name: "AirtelTigo Data Bundle",
    isp: "AirtelTigo",
    type: "Data",
    description: null,
    offerSlug: "at-data",
    volumes: [1, 2],
  },
];

describe("Gigzhub product mappings", () => {
  it("only accepts a mapped offer with the same network and volume", () => {
    expect(isValidGigzhubProductMapping("mtn", "2 GB", "mtn-data", offers)).toBe(true);
    expect(isValidGigzhubProductMapping("telecel", "2 GB", "mtn-data", offers)).toBe(false);
    expect(isValidGigzhubProductMapping("mtn", "10 GB", "mtn-data", offers)).toBe(false);
    expect(isValidGigzhubProductMapping("at", "1 GB", "at-data", offers)).toBe(true);
  });
});
