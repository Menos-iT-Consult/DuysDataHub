export type PricedProduct = {
  retailPrice: number | string | { toString(): string };
  tierPrices?: Array<{ role: string; price: number | string | { toString(): string } }>;
};

export function priceFor(product: PricedProduct, role?: string): number {
  const tierPrice = role
    ? product.tierPrices?.find((tier) => tier.role === role)?.price
    : undefined;
  const amount = Number(tierPrice ?? product.retailPrice);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Product price is invalid");
  }
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}
