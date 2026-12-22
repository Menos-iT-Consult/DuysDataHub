import { getAdminUser, forbidden } from "@/lib/admin";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  const networks = await prisma.network.findMany({
    orderBy: { sortOrder: "asc" },
    select: { id: true, slug: true, name: true, active: true, sortOrder: true },
  });
  return Response.json(networks);
}
