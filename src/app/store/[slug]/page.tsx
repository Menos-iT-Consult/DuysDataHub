import { notFound } from "next/navigation";
import { meetsStorePriceFloor } from "@/domain/storefront";
import { prisma } from "@/lib/prisma";
import { Storefront } from "./storefront";

export const dynamic = "force-dynamic";

export default async function PublicStorePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const store = await prisma.user.findUnique({
    where: { storeSlug: slug },
    select: { id: true, storeName: true, storeSlug: true, role: true },
  });
  if (!store || (store.role !== "agent" && store.role !== "b2b")) notFound();

  const networks = await prisma.network.findMany({
    where: { active: true },
    orderBy: { sortOrder: "asc" },
    include: {
      products: {
        where: { active: true },
        orderBy: { retailPrice: "asc" },
        include: {
          tierPrices: true,
          storePrices: { where: { resellerId: store.id } },
        },
      },
    },
  });
  return (
    <Storefront
      storeName={store.storeName ?? "Data Store"}
      storeSlug={store.storeSlug!}
      networks={networks.map((network) => ({
        id: network.slug,
        name: network.name,
        products: network.products.map((product) => {
          const base = product.tierPrices.find((item) => item.role === "agent")?.price ?? product.retailPrice;
          const configured = product.storePrices[0]?.price;
          return {
            code: product.code,
            name: product.name,
            kind: product.kind,
            dataAmount: product.dataAmount,
            price: (configured && meetsStorePriceFloor(configured.toNumber(), product) ? configured : base).toFixed(2),
          };
        }),
      }))}
    />
  );
}
