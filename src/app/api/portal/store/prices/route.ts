import { z } from "zod";
import { meetsStorePriceFloor, resellerBasePrice } from "@/domain/storefront";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";

const pricesSchema = z.object({
  prices: z.array(z.object({
    productCode: z.string().min(1).max(80),
    price: z.number().finite().min(0).max(100000),
  })).max(300),
}).refine(({ prices }) => new Set(prices.map((item) => item.productCode)).size === prices.length);

export async function GET() {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return Response.json({ error: "Partner access is required." }, { status: 403 });
  }
  const products = await prisma.product.findMany({
    where: { active: true, network: { active: true } },
    orderBy: [{ network: { sortOrder: "asc" } }, { kind: "asc" }, { retailPrice: "asc" }],
    include: {
      network: { select: { name: true } },
      tierPrices: true,
      storePrices: { where: { resellerId: user.id } },
    },
  });
  return Response.json({
    products: products.map((product) => {
      const basePrice = resellerBasePrice(product);
      const configuredPrice = product.storePrices[0]?.price.toNumber();
      const validConfiguredPrice = configuredPrice !== undefined && meetsStorePriceFloor(configuredPrice, product);
      return {
        code: product.code,
        name: product.name,
        kind: product.kind,
        network: product.network.name,
        dataAmount: product.dataAmount,
        basePrice: basePrice.toFixed(2),
        price: (validConfiguredPrice ? configuredPrice : basePrice).toFixed(2),
        hasCustomPrice: validConfiguredPrice,
      };
    }),
  });
}

export async function PUT(request: Request) {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return Response.json({ error: "Partner access is required." }, { status: 403 });
  }
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = pricesSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Provide valid, unique product prices." }, { status: 422 });

  const products = await prisma.product.findMany({
    where: { code: { in: parsed.data.prices.map((item) => item.productCode) }, active: true, network: { active: true } },
    include: { tierPrices: true },
  });
  if (products.length !== parsed.data.prices.length) {
    return Response.json({ error: "One or more products are unavailable." }, { status: 422 });
  }
  const productByCode = new Map(products.map((product) => [product.code, product]));
  for (const item of parsed.data.prices) {
    const product = productByCode.get(item.productCode);
    if (!product || !meetsStorePriceFloor(item.price, product)) {
      return Response.json({
        error: `${item.productCode} must be priced at or above its current admin-set agent price.`,
      }, { status: 422 });
    }
  }

  await prisma.$transaction(async (tx) => {
    for (const item of parsed.data.prices) {
      const product = productByCode.get(item.productCode)!;
      await tx.storeProductPrice.upsert({
        where: { resellerId_productId: { resellerId: user.id, productId: product.id } },
        create: { resellerId: user.id, productId: product.id, price: item.price.toFixed(2) },
        update: { price: item.price.toFixed(2) },
      });
    }
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        action: "storefront.prices_updated",
        entityType: "storefront",
        entityId: user.id,
        details: { productCount: parsed.data.prices.length },
      },
    });
  });
  return Response.json({ updated: parsed.data.prices.length });
}
