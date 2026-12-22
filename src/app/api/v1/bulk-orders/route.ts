import { NextRequest } from "next/server";
import { bulkOrderInputSchema } from "@/domain/validation";
import { apiError, authenticateApiKey } from "@/lib/api-keys";
import { createApiWalletBulkOrders, OrderProviderError, OrderValidationError } from "@/lib/order-service";

export async function POST(request: NextRequest) {
  const principal = await authenticateApiKey(request, "orders:create");
  if (principal instanceof Response) return principal;
  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return apiError(400, "idempotency_key_required", "Provide an Idempotency-Key header (maximum 128 characters).");
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError(400, "invalid_json", "Request body must be valid JSON.");
  }
  const parsed = bulkOrderInputSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json({
      error: { code: "validation_error", message: "Submit 1-100 valid recipients and accept the non-refundable policy." },
    }, { status: 422 });
  }
  try {
    const result = await createApiWalletBulkOrders({
      userId: principal.userId,
      role: principal.role,
      idempotencyKey,
      items: parsed.data.items,
    });
    return Response.json({
      data: {
        batchRef: result.batch.ref,
        totalAmount: result.batch.totalAmount.toFixed(2),
        currency: "GHS",
        items: result.orders.map((order, index) => ({
          ref: order.ref,
          status: order.status,
          price: order.price.toFixed(2),
          recipientMsisdn: order.recipientMsisdn,
          productCode: parsed.data.items[index].productCode,
        })),
      },
    }, { status: result.replayed ? 200 : 201, headers: { "Idempotent-Replay": String(result.replayed) } });
  } catch (error) {
    if (error instanceof Error && error.message === "Insufficient wallet balance.") {
      return apiError(409, "insufficient_balance", error.message);
    }
    if (error instanceof OrderProviderError) {
      return apiError(error.status, error.status === 429 ? "rate_limited" : "provider_unavailable", error.message);
    }
    if (error instanceof OrderValidationError) {
      return apiError(422, "invalid_bulk_order", error.message);
    }
    throw error;
  }
}
