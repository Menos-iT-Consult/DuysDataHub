import { meetsStorePriceFloor, resellerBasePrice } from "@/domain/storefront";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const reseller = await prisma.user.findUnique({
    where: { storeSlug: slug },
    select: { id: true, storeName: true, storeSlug: true, role: true },
  });
  if (!reseller || (reseller.role !== "agent" && reseller.role !== "b2b")) {
    return Response.json({ error: "Storefront not found." }, { status: 404 });
  }
  const networks = await prisma.network.findMany({
    where: { active: true },
    orderBy: { sortOrder: "asc" },
    include: {
      products: {
        where: { active: true },
        orderBy: { retailPrice: "asc" },
        include: {
          tierPrices: true,
          storePrices: { where: { resellerId: reseller.id } },
        },
      },
    },
  });
  return Response.json({
    store: { name: reseller.storeName ?? "Data Store", slug: reseller.storeSlug },
    networks: networks.map((network) => ({
      id: network.slug,
      name: network.name,
      products: network.products.map((product) => {
        const basePrice = resellerBasePrice(product);
        const configuredPrice = product.storePrices[0]?.price.toNumber();
        return {
          code: product.code,
          name: product.name,
          kind: product.kind,
          dataAmount: product.dataAmount,
          price: (configuredPrice !== undefined && meetsStorePriceFloor(configuredPrice, product)
            ? configuredPrice
            : basePrice).toFixed(2),
          currency: "GHS",
        };
      }),
    })),
  });
}
