import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { acquireProviderRequestSlot } from "@/lib/provider-rate-limit";
import { getFulfillmentProvider, type FulfillmentBalance, type FulfillmentOffer } from "@/lib/providers/fulfillment";

const OFFERS_KEY = "gigzhub.offers";
const BALANCE_KEY = "gigzhub.balance";
const BALANCE_THRESHOLD_KEY = "gigzhub.low_balance_threshold";
const DEFAULT_LOW_BALANCE_THRESHOLD = 50;
const BALANCE_CACHE_MS = 15_000;

const offerSchema = z.object({
  name: z.string(),
  isp: z.string(),
  type: z.string(),
  description: z.string().nullable(),
  offerSlug: z.string().min(1),
  volumes: z.array(z.number().finite().nonnegative()),
});

const balanceSchema = z.object({
  balance: z.number().finite().nonnegative(),
  currency: z.string().min(1),
  timestamp: z.string().datetime(),
});

export class GigzhubRateLimitError extends Error {}

export type CachedGigzhubOffers = {
  offers: FulfillmentOffer[];
  syncedAt: string | null;
};

async function getSetting(key: string) {
  return prisma.platformSetting.findUnique({ where: { key } });
}

async function setSetting(key: string, value: string) {
  await prisma.platformSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

export async function getCachedGigzhubOffers(): Promise<CachedGigzhubOffers> {
  const setting = await getSetting(OFFERS_KEY);
  if (!setting) return { offers: [], syncedAt: null };
  let value: unknown;
  try {
    value = JSON.parse(setting.value);
  } catch {
    throw new Error("Stored Gigzhub catalog data is invalid.");
  }
  const parsed = z.object({
    offers: z.array(offerSchema),
    syncedAt: z.string().datetime(),
  }).safeParse(value);
  if (!parsed.success) throw new Error("Stored Gigzhub catalog data is invalid.");
  return parsed.data;
}

function normalizedNetwork(value: string): string {
  const network = value.toLowerCase().replace(/[^a-z0-9]/g, "");
  return network === "at" ? "airteltigo" : network;
}

function dataVolume(value: string | null): number | null {
  const match = value?.trim().match(/^(\d+(?:\.\d+)?)\s*GB$/i);
  return match ? Number(match[1]) : null;
}

export function isValidGigzhubProductMapping(
  networkSlug: string,
  dataAmount: string | null,
  offerSlug: string,
  offers: FulfillmentOffer[],
): boolean {
  const volume = dataVolume(dataAmount);
  return volume !== null && offers.some((offer) =>
    offer.offerSlug === offerSlug &&
    normalizedNetwork(offer.isp) === normalizedNetwork(networkSlug) &&
    offer.type.toLowerCase().includes("data") &&
    offer.volumes.includes(volume),
  );
}

export async function syncGigzhubOffers(): Promise<{ offers: FulfillmentOffer[]; syncedAt: string; mappedProducts: number }> {
  if (await acquireProviderRequestSlot("gigzhub:other", 12_100)) {
    throw new GigzhubRateLimitError("Gigzhub offer sync is rate-limited; try again shortly.");
  }
  const offers = await getFulfillmentProvider().getOffers();
  if (!offers) throw new Error("Gigzhub offers are unavailable while mock fulfillment is active.");
  const products = await prisma.product.findMany({
    where: { kind: "data", providerProductCode: null },
    include: { network: { select: { slug: true } } },
  });
  const autoMappings = products.flatMap((product) => {
    const volume = dataVolume(product.dataAmount);
    if (volume === null) return [];
    const matches = offers.filter((offer) =>
      offer.type.toLowerCase().includes("data") &&
      normalizedNetwork(offer.isp) === normalizedNetwork(product.network.slug) &&
      offer.volumes.includes(volume),
    );
    return matches.length === 1 ? [{ id: product.id, offerSlug: matches[0].offerSlug }] : [];
  });
  const syncedAt = new Date().toISOString();
  await prisma.$transaction(async (tx) => {
    for (const mapping of autoMappings) {
      await tx.product.updateMany({
        where: { id: mapping.id, providerProductCode: null },
        data: { providerProductCode: mapping.offerSlug },
      });
    }
    await tx.platformSetting.upsert({
      where: { key: OFFERS_KEY },
      create: { key: OFFERS_KEY, value: JSON.stringify({ offers, syncedAt }) },
      update: { value: JSON.stringify({ offers, syncedAt }) },
    });
    await tx.auditLog.create({
      data: {
        action: "gigzhub.catalog_synced",
        entityType: "provider_catalog",
        entityId: "gigzhub",
        details: { offers: offers.length, mappedProducts: autoMappings.length },
      },
    });
  });
  return { offers, syncedAt, mappedProducts: autoMappings.length };
}

export async function getGigzhubLowBalanceThreshold(): Promise<number> {
  const setting = await getSetting(BALANCE_THRESHOLD_KEY);
  if (!setting) return DEFAULT_LOW_BALANCE_THRESHOLD;
  const threshold = Number(setting.value);
  if (!Number.isFinite(threshold) || threshold < 0) {
    throw new Error("Stored Gigzhub low-balance threshold is invalid.");
  }
  return threshold;
}

export async function setGigzhubLowBalanceThreshold(threshold: number): Promise<void> {
  await setSetting(BALANCE_THRESHOLD_KEY, threshold.toFixed(2));
}

export type GigzhubBalanceState =
  | {
    status: "available";
    amount: string;
    currency: string;
    timestamp: string;
    threshold: string;
    lowBalance: boolean;
    stale: boolean;
    message?: string;
  }
  | { status: "unavailable" | "error"; message: string; threshold: string };

function displayBalance(
  balance: FulfillmentBalance,
  threshold: number,
  stale: boolean,
  message?: string,
): GigzhubBalanceState {
  return {
    status: "available",
    amount: balance.balance.toFixed(2),
    currency: balance.currency,
    timestamp: balance.timestamp,
    threshold: threshold.toFixed(2),
    lowBalance: balance.balance <= threshold,
    stale,
    ...(message ? { message } : {}),
  };
}

async function getCachedBalance(): Promise<{ balance: FulfillmentBalance; fetchedAt: Date } | null> {
  const setting = await getSetting(BALANCE_KEY);
  if (!setting) return null;
  let value: unknown;
  try {
    value = JSON.parse(setting.value);
  } catch {
    throw new Error("Stored Gigzhub balance data is invalid.");
  }
  const parsed = balanceSchema.safeParse(value);
  if (!parsed.success) throw new Error("Stored Gigzhub balance data is invalid.");
  return { balance: parsed.data, fetchedAt: setting.updatedAt };
}

export async function getGigzhubBalanceState(): Promise<GigzhubBalanceState> {
  const threshold = await getGigzhubLowBalanceThreshold();
  const provider = getFulfillmentProvider();
  if (provider.name === "mock") {
    return {
      status: "unavailable",
      message: "Gigzhub balance is unavailable while mock fulfillment is active.",
      threshold: threshold.toFixed(2),
    };
  }

  const cached = await getCachedBalance();
  if (cached && Date.now() - cached.fetchedAt.getTime() < BALANCE_CACHE_MS) {
    return displayBalance(cached.balance, threshold, false);
  }
  let nextAllowedAt: Date | null;
  try {
    nextAllowedAt = await acquireProviderRequestSlot("gigzhub:other", 12_100);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gigzhub balance refresh could not be scheduled.";
    return cached
      ? displayBalance(cached.balance, threshold, true, `Showing cached balance; refresh could not be scheduled: ${message}`)
      : { status: "error", message, threshold: threshold.toFixed(2) };
  }
  if (nextAllowedAt) {
    return cached
      ? displayBalance(cached.balance, threshold, true, "Showing cached balance; provider refresh limit reached.")
      : { status: "error", message: "Gigzhub balance refresh limit reached; try again shortly.", threshold: threshold.toFixed(2) };
  }
  try {
    const balance = await provider.getBalance();
    if (!balance) {
      return {
        status: "unavailable",
        message: "Gigzhub balance is unavailable for the configured fulfillment provider.",
        threshold: threshold.toFixed(2),
      };
    }
    await setSetting(BALANCE_KEY, JSON.stringify(balance));
    return displayBalance(balance, threshold, false);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gigzhub balance request failed.";
    return cached
      ? displayBalance(cached.balance, threshold, true, `Showing cached balance; refresh failed: ${message}`)
      : { status: "error", message, threshold: threshold.toFixed(2) };
  }
}
