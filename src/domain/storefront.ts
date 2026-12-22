import { priceFor } from "./pricing";

export function suggestedStoreSlug(name: string | null, email: string, userId: string): string {
  const identity = name?.trim() || email.split("@")[0];
  const base = identity
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 22)
    .replace(/-$/g, "");
  return `${base || "store"}-${userId.slice(-6).toLowerCase()}`;
}

export function resellerBasePrice(product: Parameters<typeof priceFor>[0]): number {
  return priceFor(product, "agent");
}

export function meetsStorePriceFloor(
  price: number,
  product: Parameters<typeof priceFor>[0],
): boolean {
  return Number.isFinite(price) && price >= resellerBasePrice(product);
}

export const RESERVED_STORE_SLUGS = new Set([
  "admin", "api", "docs", "login", "logout", "portal", "register", "store",
]);
