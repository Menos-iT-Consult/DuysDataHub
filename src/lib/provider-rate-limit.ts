import { prisma } from "@/lib/prisma";

export async function acquireProviderRequestSlot(key: string, minimumIntervalMs: number): Promise<Date | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO "PlatformSetting" ("key", "value", "updatedAt")
      VALUES (${`provider-rate:${key}`}, '', NOW())
      ON CONFLICT ("key") DO NOTHING
    `;
    const [setting] = await tx.$queryRaw<Array<{ value: string }>>`
      SELECT "value" FROM "PlatformSetting" WHERE "key" = ${`provider-rate:${key}`} FOR UPDATE
    `;
    if (!setting) throw new Error("Provider rate-limit state could not be locked.");
    const lastRequestAt = Date.parse(setting.value);
    const now = Date.now();
    const nextAllowedAt = Number.isFinite(lastRequestAt) ? lastRequestAt + minimumIntervalMs : now;
    if (nextAllowedAt > now) return new Date(nextAllowedAt);
    await tx.platformSetting.update({
      where: { key: `provider-rate:${key}` },
      data: { value: new Date(now).toISOString() },
    });
    return null;
  });
}
