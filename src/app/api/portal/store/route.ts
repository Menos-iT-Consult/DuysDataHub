import { z } from "zod";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";
import { RESERVED_STORE_SLUGS, suggestedStoreSlug } from "@/domain/storefront";

const profileSchema = z.object({
  storeName: z.string().trim().min(2).max(80),
  storeSlug: z.string().trim().toLowerCase().min(3).max(30)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return Response.json({ error: "Partner access is required." }, { status: 403 });
  }
  const profile = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { name: true, email: true, username: true, storeName: true, storeSlug: true },
  });
  return Response.json({
    storeName: profile.storeName ?? profile.name ?? "My Data Store",
    storeSlug: profile.username ?? profile.storeSlug ?? suggestedStoreSlug(profile.name, profile.email, user.id),
  });
}

export async function PATCH(request: Request) {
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
  const parsed = profileSchema.safeParse(body);
  if (!parsed.success || RESERVED_STORE_SLUGS.has(parsed.data.storeSlug)) {
    return Response.json({ error: "Choose a valid store name and an available store link." }, { status: 422 });
  }
  try {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { ...parsed.data, username: parsed.data.storeSlug },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: "storefront.profile_updated",
          entityType: "storefront",
          entityId: user.id,
          details: parsed.data,
        },
      });
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      return Response.json({ error: "That storefront link is already in use." }, { status: 409 });
    }
    throw error;
  }
  return Response.json({ ...parsed.data, url: `/store/${parsed.data.storeSlug}` });
}
