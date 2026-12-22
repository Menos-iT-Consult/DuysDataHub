import { NextRequest } from "next/server";
import { bulkOrderInputSchema } from "@/domain/validation";
import { createApiWalletBulkOrders, OrderProviderError, OrderValidationError } from "@/lib/order-service";
import { getSessionUser } from "@/lib/session";
import { isSameOrigin } from "@/lib/request-security";

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return Response.json({ error: "Partner access is required." }, { status: 403 });
  }
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return Response.json({ error: "An Idempotency-Key header is required." }, { status: 400 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = bulkOrderInputSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json({ error: "Submit 1-100 valid recipients and accept the non-refundable policy." }, { status: 422 });
  }
  try {
    const result = await createApiWalletBulkOrders({
      userId: user.id,
      role: user.role,
      idempotencyKey,
      items: parsed.data.items,
    });
    return Response.json({
      batchRef: result.batch.ref,
      totalAmount: result.batch.totalAmount.toFixed(2),
      replayed: result.replayed,
      items: result.orders.map((order, index) => ({
        ref: order.ref,
        status: order.status,
        price: order.price.toFixed(2),
        recipientMsisdn: order.recipientMsisdn,
        productCode: parsed.data.items[index].productCode,
      })),
    }, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof OrderProviderError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Error && error.message === "Insufficient wallet balance.") {
      return Response.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof OrderValidationError) {
      return Response.json({ error: error.message }, { status: 422 });
    }
    throw error;
  }
}
