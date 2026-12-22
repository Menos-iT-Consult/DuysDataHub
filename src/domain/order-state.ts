export const orderTransitions = {
  created: ["pending_payment", "wallet_reserved", "cancelled"],
  pending_payment: ["paid", "cancelled"],
  paid: ["dispatching"],
  wallet_reserved: ["dispatching"],
  dispatching: ["delivered", "failed_dispatch"],
  delivered: [],
  failed_dispatch: ["dispatching"],
  cancelled: [],
} as const;

export type OrderState = keyof typeof orderTransitions;

export function canTransition(from: OrderState, to: OrderState): boolean {
  return (orderTransitions[from] as readonly string[]).includes(to);
}

export function assertTransition(from: OrderState, to: OrderState): void {
  if (!canTransition(from, to)) {
    throw new Error(`Invalid order transition: ${from} -> ${to}`);
  }
}
