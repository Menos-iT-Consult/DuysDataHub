import { NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/session";
import { createApiWalletOrder, OrderProviderError, OrderValidationError } from "@/lib/order-service";

const portalOrderSchema = z.object({
  productCode: z.string().min(1).max(80),
  recipientMsisdn: z.string().regex(/^(?:\+233|0)\d{9}$/),
});

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return Response.json({ error: "Partner access is required." }, { status: 403 });
  }
  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return Response.json({ error: "An Idempotency-Key header is required." }, { status: 400 });
  }
  let payload: unknown;
  try { payload = await request.json(); } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
  const parsed = portalOrderSchema.safeParse(payload);
  if (!parsed.success) return Response.json({ error: "Check the product and recipient number." }, { status: 422 });
  try {
    const result = await createApiWalletOrder({
      userId: user.id,
      role: user.role,
      idempotencyKey,
      productCode: parsed.data.productCode,
      recipientMsisdn: parsed.data.recipientMsisdn,
    });
    return Response.json({ ref: result.order.ref, status: result.order.status, replayed: result.replayed }, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof OrderProviderError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof OrderValidationError) {
      return Response.json({ error: error.message }, { status: 422 });
    }
    if (error instanceof Error) return Response.json({ error: error.message }, { status: error.message.includes("balance") ? 409 : 422 });
    throw error;
  }
}
