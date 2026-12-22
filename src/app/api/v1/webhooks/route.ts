import { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, authenticateApiKey } from "@/lib/api-keys";
import { encryptWebhookSecret, InvalidWebhookUrlError, newWebhookSecret, validateWebhookUrl } from "@/lib/customer-webhooks";
import { prisma } from "@/lib/prisma";

const webhookSchema = z.object({
  url: z.string().url().max(2048),
  events: z.array(z.enum(["order.delivered", "order.failed"])).min(1).max(2),
});

export async function GET(request: NextRequest) {
  const principal = await authenticateApiKey(request, "webhooks:manage");
  if (principal instanceof Response) return principal;
  const endpoints = await prisma.outboundWebhook.findMany({
    where: { userId: principal.userId },
    select: { id: true, url: true, events: true, active: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  return Response.json({ data: endpoints });
}

export async function POST(request: NextRequest) {
  const principal = await authenticateApiKey(request, "webhooks:manage");
  if (principal instanceof Response) return principal;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "invalid_json", "Request body must be valid JSON.");
  }
  const parsed = webhookSchema.safeParse(body);
  if (!parsed.success) return apiError(422, "validation_error", "Provide a valid HTTPS URL and supported event list.");
  try {
    const { url } = await validateWebhookUrl(parsed.data.url);
    const secret = newWebhookSecret();
    const endpoint = await prisma.outboundWebhook.create({
      data: {
        userId: principal.userId,
        url: url.toString(),
        secretEncrypted: encryptWebhookSecret(secret),
        events: [...new Set(parsed.data.events)],
      },
      select: { id: true, url: true, events: true, createdAt: true },
    });
    return Response.json({ data: endpoint, secret }, { status: 201 });
  } catch (error) {
    if (error instanceof InvalidWebhookUrlError) {
      return apiError(422, "invalid_webhook_url", error.message);
    }
    throw error;
  }
}
