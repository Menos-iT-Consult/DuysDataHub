import { NextRequest } from "next/server";
import { orderInputSchema } from "@/domain/validation";
import { createStorefrontOrder, OrderProviderError, OrderValidationError } from "@/lib/order-service";
import { consumeRateLimit, rateLimitKey } from "@/lib/rate-limit";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  if (!(await consumeRateLimit(rateLimitKey(request, "storefront-order"), 20, 60_000))) {
    return Response.json({ error: "Too many order attempts. Try again shortly." }, { status: 429 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = orderInputSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json({ error: "Check the order details and accept the non-refundable policy." }, { status: 422 });
  }
  const { slug } = await context.params;
  try {
    const order = await createStorefrontOrder({ storeSlug: slug, ...parsed.data });
    return Response.json({
      orderRef: order.ref,
      status: order.status,
      price: order.price.toFixed(2),
      currency: order.currency,
    }, { status: 201 });
  } catch (error) {
    if (error instanceof OrderValidationError) {
      return Response.json({ error: error.message }, { status: 422 });
    }
    if (error instanceof OrderProviderError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
