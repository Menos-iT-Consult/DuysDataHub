import { z } from "zod";
import { getAdminUser, forbidden } from "@/lib/admin";
import { normalizeGhanaPhoneNumber } from "@/lib/ghana-phone";
import { isSameOrigin } from "@/lib/request-security";
import { prisma } from "@/lib/prisma";

const whatsappSettingKey = "whatsapp_support_number";
const settingsSchema = z.object({
  whatsappSupportNumber: z.string().trim().max(40),
}).strict();

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return forbidden();

  const setting = await prisma.platformSetting.findUnique({ where: { key: whatsappSettingKey } });
  const number = setting ? normalizeGhanaPhoneNumber(setting.value) : null;
  return Response.json({ whatsappSupportNumber: number ?? null });
}

export async function PATCH(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Provide a valid Ghanaian WhatsApp number." }, { status: 422 });

  const number = normalizeGhanaPhoneNumber(parsed.data.whatsappSupportNumber);
  if (number === undefined) return Response.json({ error: "Provide a valid Ghanaian WhatsApp number." }, { status: 422 });

  await prisma.$transaction(async (tx) => {
    if (number) {
      await tx.platformSetting.upsert({
        where: { key: whatsappSettingKey },
        create: { key: whatsappSettingKey, value: number },
        update: { value: number },
      });
    } else {
      await tx.platformSetting.deleteMany({ where: { key: whatsappSettingKey } });
    }
    await tx.auditLog.create({
      data: {
        actorId: admin.id,
        action: "support.whatsapp_number_updated",
        entityType: "platform_setting",
        entityId: whatsappSettingKey,
        details: { configured: Boolean(number) },
      },
    });
  });

  return Response.json({ whatsappSupportNumber: number });
}
