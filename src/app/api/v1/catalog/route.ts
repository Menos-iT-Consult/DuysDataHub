import { NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/api-keys";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authorization = request.headers.get("authorization");
  let role: string | undefined;
  if (authorization) {
    const principal = await authenticateApiKey(request, "catalog:read");
    if (principal instanceof Response) return principal;
    role = principal.role;
  }

  const networks = await prisma.network.findMany({
    where: { active: true },
    orderBy: { sortOrder: "asc" },
    include: {
      products: {
        where: { active: true },
        orderBy: { retailPrice: "asc" },
        include: { tierPrices: true },
      },
    },
  });
  return Response.json({
    data: networks.map((network) => ({
      id: network.slug,
      name: network.name,
      products: network.products.map((product) => ({
        code: product.code,
        name: product.name,
        kind: product.kind,
        dataAmount: product.dataAmount,
        price: (product.tierPrices.find((tier) => tier.role === role)?.price ?? product.retailPrice).toFixed(2),
        currency: "GHS",
      })),
    })),
  });
}
