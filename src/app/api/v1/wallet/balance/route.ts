import { NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/api-keys";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  const principal = await authenticateApiKey(request, "wallet:read");
  if (principal instanceof Response) return principal;
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: principal.userId },
    select: { walletBalance: true },
  });
  return Response.json({ data: { balance: user.walletBalance.toFixed(2), currency: "GHS" } });
}
