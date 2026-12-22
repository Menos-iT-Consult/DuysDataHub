import { z } from "zod";
import { getAdminUser, forbidden } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";

const productSchema = z.object({
  networkId: z.string().min(1),
  code: z.string().trim().min(2).max(80).regex(/^[A-Z0-9_-]+$/),
  name: z.string().trim().min(2).max(120),
  kind: z.enum(["data", "afa"]),
  dataAmount: z.string().trim().max(40).optional(),
  retailPrice: z.number().finite().min(0).max(100000),
  providerProductCode: z.string().trim().max(120).optional(),
  afaFields: z.array(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,40}$/)).max(30).optional(),
  tierPrices: z.object({
    agent: z.number().finite().min(0).max(100000).optional(),
    b2b: z.number().finite().min(0).max(100000).optional(),
  }).optional(),
});

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  const products = await prisma.product.findMany({
    orderBy: [{ network: { sortOrder: "asc" } }, { kind: "asc" }, { retailPrice: "asc" }],
    include: { network: { select: { name: true } }, tierPrices: true },
  });
  return Response.json(products.map((product) => ({
    code: product.code,
    name: product.name,
    kind: product.kind,
    dataAmount: product.dataAmount,
    networkId: product.networkId,
    network: product.network.name,
    active: product.active,
    retailPrice: product.retailPrice.toFixed(2),
    providerProductCode: product.providerProductCode,
    tiers: Object.fromEntries(product.tierPrices.map((tier) => [tier.role, tier.price.toFixed(2)])),
  })));
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = productSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Invalid product details." }, { status: 422 });

  const item = parsed.data;
  const product = await prisma.$transaction(async (tx) => {
    const created = await tx.product.create({
      data: {
        networkId: item.networkId,
        code: item.code,
        name: item.name,
        kind: item.kind,
        dataAmount: item.dataAmount,
        retailPrice: item.retailPrice.toFixed(2),
        providerProductCode: item.providerProductCode,
        afaFields: item.afaFields,
      },
    });
    for (const role of ["agent", "b2b"] as const) {
      const price = item.tierPrices?.[role];
      if (price !== undefined) {
        await tx.tierPrice.create({
          data: { productId: created.id, role, price: price.toFixed(2) },
        });
      }
    }
    await tx.auditLog.create({
      data: {
        actorId: admin.id,
        action: "catalog.product_created",
        entityType: "product",
        entityId: created.id,
        details: { code: created.code },
      },
    });
    return created;
  });
  return Response.json({ id: product.id, code: product.code }, { status: 201 });
}
