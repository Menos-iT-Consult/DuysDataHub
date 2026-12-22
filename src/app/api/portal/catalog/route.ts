import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return Response.json({ error: "Partner access is required." }, { status: 403 });
  }
  const networks = await prisma.network.findMany({
    where: { active: true },
    orderBy: { sortOrder: "asc" },
    include: {
      products: {
        where: { active: true },
        include: { tierPrices: true },
        orderBy: { retailPrice: "asc" },
      },
    },
  });
  return Response.json({
    networks: networks.map((network) => ({
      id: network.slug,
      name: network.name,
      products: network.products.map((product) => ({
        code: product.code,
        name: product.name,
        kind: product.kind,
        dataAmount: product.dataAmount,
        price: (product.tierPrices.find((tier) => tier.role === user.role)?.price ?? product.retailPrice).toFixed(2),
      })),
    })),
  });
}
