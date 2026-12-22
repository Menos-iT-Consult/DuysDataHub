import { describe, expect, it } from "vitest";
import { assertTransition, canTransition } from "./order-state";

describe("order state machine", () => {
  it("allows the expected payment, dispatch, delivery and retry transitions", () => {
    expect(canTransition("pending_payment", "paid")).toBe(true);
    expect(canTransition("wallet_reserved", "dispatching")).toBe(true);
    expect(canTransition("dispatching", "delivered")).toBe(true);
    expect(canTransition("failed_dispatch", "dispatching")).toBe(true);
  });

  it("rejects payment reversal and terminal-state changes", () => {
    expect(canTransition("delivered", "failed_dispatch")).toBe(false);
    expect(() => assertTransition("pending_payment", "delivered")).toThrow("Invalid order transition");
  });
});
