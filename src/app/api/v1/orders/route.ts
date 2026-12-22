import { NextRequest } from "next/server";
import { apiError, authenticateApiKey } from "@/lib/api-keys";
import { apiOrderInputSchema } from "@/domain/validation";
import { createApiWalletOrder, OrderProviderError, OrderValidationError } from "@/lib/order-service";
import { prisma } from "@/lib/prisma";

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

  const parsed = apiOrderInputSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json(
      { error: { code: "validation_error", message: "Invalid order details.", details: parsed.error.flatten() } },
      { status: 422 },
    );
  }

  try {
    const result = await createApiWalletOrder({
      userId: principal.userId,
      role: principal.role,
      idempotencyKey,
      productCode: parsed.data.productCode,
      recipientMsisdn: parsed.data.recipientMsisdn,
      afaDetails: parsed.data.afaDetails,
    });
    return Response.json(
      { data: { ref: result.order.ref, status: result.order.status, price: result.order.price.toFixed(2) } },
      { status: result.replayed ? 200 : 201, headers: { "Idempotent-Replay": String(result.replayed) } },
    );
  } catch (error) {
    const replay = await prisma.order.findUnique({
      where: { userId_idempotencyKey: { userId: principal.userId, idempotencyKey } },
    });
    if (replay) {
      return Response.json(
        { data: { ref: replay.ref, status: replay.status, price: replay.price.toFixed(2) } },
        { status: 200, headers: { "Idempotent-Replay": "true" } },
      );
    }
    if (error instanceof Error && error.message === "Insufficient wallet balance.") {
      return apiError(409, "insufficient_balance", error.message);
    }
    if (error instanceof Error && error.message === "This product is not available.") {
      return apiError(404, "product_not_found", error.message);
    }
    if (error instanceof OrderProviderError) {
      return apiError(error.status, error.status === 429 ? "rate_limited" : "provider_unavailable", error.message);
    }
    if (error instanceof OrderValidationError) {
      return apiError(422, "invalid_order", error.message);
    }
    throw error;
  }
}
