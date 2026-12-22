import { z } from "zod";
import { getAdminUser, forbidden } from "@/lib/admin";
import { getCachedGigzhubOffers, getGigzhubLowBalanceThreshold, GigzhubRateLimitError, setGigzhubLowBalanceThreshold, syncGigzhubOffers } from "@/lib/gigzhub-admin";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";

const thresholdSchema = z.object({
  lowBalanceThreshold: z.number().finite().min(0).max(1_000_000),
});

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  const [catalog, lowBalanceThreshold] = await Promise.all([
    getCachedGigzhubOffers(),
    getGigzhubLowBalanceThreshold(),
  ]);
  return Response.json({ ...catalog, lowBalanceThreshold: lowBalanceThreshold.toFixed(2) });
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    const result = await syncGigzhubOffers();
    return Response.json(result);
  } catch (error) {
    if (error instanceof GigzhubRateLimitError) {
      return Response.json({ error: error.message }, { status: 429 });
    }
    console.error("Could not sync Gigzhub catalog:", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Gigzhub catalog sync failed." },
      { status: 502 },
    );
  }
}

export async function PATCH(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = thresholdSchema.safeParse(payload);
  if (!parsed.success) return Response.json({ error: "Provide a valid low-balance threshold." }, { status: 422 });

  await setGigzhubLowBalanceThreshold(parsed.data.lowBalanceThreshold);
  await prisma.auditLog.create({
    data: {
      actorId: admin.id,
      action: "gigzhub.low_balance_threshold_updated",
      entityType: "provider_setting",
      entityId: "gigzhub",
      details: { threshold: parsed.data.lowBalanceThreshold.toFixed(2) },
    },
  });
  return Response.json({ lowBalanceThreshold: parsed.data.lowBalanceThreshold.toFixed(2) });
}
