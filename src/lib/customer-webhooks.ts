import { createCipheriv, createDecipheriv, createHmac, randomBytes, createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import type { Prisma } from "@prisma/client";

function encryptionKey(): Buffer {
  const secret = process.env.API_KEY_PEPPER;
  if (!secret || secret.length < 32) throw new Error("API_KEY_PEPPER must be set to encrypt webhook secrets.");
  return createHash("sha256").update(secret).digest();
}

export function newWebhookSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function encryptWebhookSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return `${iv.toString("hex")}.${cipher.getAuthTag().toString("hex")}.${encrypted.toString("hex")}`;
}

function decryptWebhookSecret(value: string): string {
  const [ivHex, tagHex, dataHex] = value.split(".");
  if (!ivHex || !tagHex || !dataHex) throw new Error("Encrypted webhook secret is malformed.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
}

function isPublicIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts;
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && (b === 0 || (b === 88 && parts[2] === 99))) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) ||
    (a === 203 && b === 0)
  );
}

export class InvalidWebhookUrlError extends Error {}

export async function validateWebhookUrl(value: string): Promise<{ url: URL; address: string }> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new InvalidWebhookUrlError("Webhook URL is invalid.");
  }
  if (url.protocol !== "https:" || url.username || url.password ||
    (url.port && url.port !== "443") || isIP(url.hostname)) {
    throw new InvalidWebhookUrlError("Webhook URL must be an HTTPS URL on the public internet.");
  }
  let resolved;
  try {
    resolved = await lookup(url.hostname, { family: 4 });
  } catch {
    throw new InvalidWebhookUrlError("Webhook URL must resolve to a public IPv4 address.");
  }
  if (!isPublicIpv4(resolved.address)) {
    throw new InvalidWebhookUrlError("Webhook URL must resolve to a public IPv4 address.");
  }
  return { url, address: resolved.address };
}

export async function sendCustomerWebhook(
  urlValue: string,
  encryptedSecret: string,
  body: string,
  eventId: string,
): Promise<number> {
  const { url, address } = await validateWebhookUrl(urlValue);
  const secret = decryptWebhookSecret(encryptedSecret);
  const signature = createHmac("sha256", secret).update(body).digest("hex");

  return new Promise((resolve, reject) => {
    const request = httpsRequest({
      protocol: "https:",
      hostname: url.hostname,
      port: 443,
      path: `${url.pathname}${url.search}`,
      method: "POST",
      servername: url.hostname,
      lookup: (_hostname, _options, callback) => callback(null, address, 4),
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
        "user-agent": "DuysDataHub-Webhooks/1.0",
        "x-duys-event-id": eventId,
        "x-duys-signature": `sha256=${signature}`,
      },
    }, (response) => {
      const statusCode = response.statusCode ?? 0;
      response.destroy();
      if (statusCode < 200 || statusCode >= 300) {
        reject(new Error(`Webhook endpoint returned HTTP ${statusCode}.`));
      } else {
        resolve(statusCode);
      }
    });
    request.setTimeout(5_000, () => request.destroy(new Error("Webhook endpoint timed out.")));
    request.on("error", reject);
    request.end(body);
  });
}

export async function enqueueOrderWebhook(
  tx: Prisma.TransactionClient,
  userId: string | null,
  event: "order.delivered" | "order.failed",
  order: { id: string; ref: string; status: string },
): Promise<void> {
  if (!userId) return;
  const endpoints = await tx.outboundWebhook.findMany({
    where: { userId, active: true, events: { has: event } },
    select: { id: true },
  });
  for (const endpoint of endpoints) {
    const eventKey = `${order.ref}:${event}`;
    const delivery = await tx.webhookDelivery.upsert({
      where: { endpointId_eventKey: { endpointId: endpoint.id, eventKey } },
      create: {
        endpointId: endpoint.id,
        eventKey,
        event,
        payload: {
          id: eventKey,
          type: event,
          data: { ref: order.ref, status: order.status },
        },
      },
      update: {},
    });
    await tx.job.upsert({
      where: { key: `webhook:${delivery.id}` },
      create: {
        type: "deliver_webhook",
        key: `webhook:${delivery.id}`,
        payload: { deliveryId: delivery.id },
      },
      update: {},
    });
  }
}
