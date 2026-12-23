import { normalizeGhanaPhoneNumber } from "@/lib/ghana-phone";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const whatsappSettingKey = "whatsapp_support_number";

export async function GET(request: Request) {
  const storeSlug = new URL(request.url).searchParams.get("storeSlug");
  if (storeSlug !== null) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(storeSlug)) {
      return Response.json({ error: "Invalid storefront link." }, { status: 400 });
    }
    const reseller = await prisma.user.findUnique({
      where: { storeSlug },
      select: { role: true, storeWhatsappNumber: true },
    });
    if (!reseller || (reseller.role !== "agent" && reseller.role !== "b2b")) {
      return Response.json({ error: "Storefront not found." }, { status: 404 });
    }
    const number = reseller.storeWhatsappNumber
      ? normalizeGhanaPhoneNumber(reseller.storeWhatsappNumber)
      : null;
    return Response.json({ whatsappNumber: number ?? null });
  }

  const setting = await prisma.platformSetting.findUnique({ where: { key: whatsappSettingKey } });
  const number = setting ? normalizeGhanaPhoneNumber(setting.value) : null;
  return Response.json({ whatsappNumber: number ?? null });
}
