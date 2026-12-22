import { UserRole } from "@prisma/client";
import { getSessionUser } from "@/lib/session";

export async function getAdminUser() {
  const user = await getSessionUser();
  if (!user || (user.role !== UserRole.ops_admin && user.role !== UserRole.super_admin)) return null;
  return user;
}

export function forbidden(): Response {
  return Response.json({ error: "Operations access is required." }, { status: 403 });
}
