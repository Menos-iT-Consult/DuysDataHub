import { z } from "zod";
import { getAdminUser, forbidden } from "@/lib/admin";
import { getCachedGigzhubOffers, isValidGigzhubProductMapping } from "@/lib/gigzhub-admin";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";

const updateSchema = z.object({
  active: z.boolean().optional(),
  retailPrice: z.number().finite().min(0).max(100000).optional(),
  providerProductCode: z.string().trim().min(1).max(120).nullable().optional(),
  tierPrices: z.object({
    agent: z.number().finite().min(0).max(100000).optional(),
    b2b: z.number().finite().min(0).max(100000).optional(),
  }).optional(),
}).refine((value) => Object.keys(value).length > 0);

export async function PATCH(request: Request, context: { params: Promise<{ code: string }> }) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Provide a valid product update." }, { status: 422 });
  const { code } = await context.params;
  const existing = await prisma.product.findUnique({ where: { code }, include: { network: true } });
  if (!existing) return Response.json({ error: "Product not found." }, { status: 404 });
  if (parsed.data.providerProductCode) {
    if (existing.kind !== "data") {
      return Response.json({ error: "Only data products can map to a Gigzhub offer." }, { status: 422 });
    }
    const catalog = await getCachedGigzhubOffers();
    if (!isValidGigzhubProductMapping(
      existing.network.slug,
      existing.dataAmount,
      parsed.data.providerProductCode,
      catalog.offers,
    )) {
      return Response.json({
        error: "Choose a synced Gigzhub data offer for this network and volume.",
      }, { status: 422 });
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.product.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.active !== undefined ? { active: parsed.data.active } : {}),
        ...(parsed.data.retailPrice !== undefined ? { retailPrice: parsed.data.retailPrice.toFixed(2) } : {}),
        ...(parsed.data.providerProductCode !== undefined
          ? { providerProductCode: parsed.data.providerProductCode }
          : {}),
      },
    });
    for (const role of ["agent", "b2b"] as const) {
      const price = parsed.data.tierPrices?.[role];
      if (price === undefined) continue;
      await tx.tierPrice.upsert({
        where: { productId_role: { productId: existing.id, role } },
        create: { productId: existing.id, role, price: price.toFixed(2) },
        update: { price: price.toFixed(2) },
      });
    }
    await tx.auditLog.create({
      data: {
        actorId: admin.id,
        action: "catalog.product_updated",
        entityType: "product",
        entityId: existing.id,
        details: parsed.data,
      },
    });
  });
  return Response.json({ updated: true, code });
}
