import { UserRole } from "@prisma/client";
import { z } from "zod";
import { getAdminUser, forbidden } from "@/lib/admin";
import { hashPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { isSameOrigin } from "@/lib/request-security";
import { MIN_PASSWORD_LENGTH } from "@/lib/password-policy";

const userSchema = z.object({
  email: z.string().email().max(254),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
  role: z.enum(["agent", "b2b", "ops_admin", "super_admin"]),
});

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  const users = await prisma.user.findMany({
    select: { id: true, email: true, name: true, role: true, walletBalance: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  return Response.json(users.map((user) => ({ ...user, walletBalance: user.walletBalance.toFixed(2) })));
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return forbidden();
  if (!isSameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = userSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Invalid user details." }, { status: 422 });
  if (admin.role !== UserRole.super_admin && parsed.data.role !== UserRole.agent && parsed.data.role !== UserRole.b2b) {
    return Response.json({ error: "Only a super administrator can create administrator accounts." }, { status: 403 });
  }

  const email = parsed.data.email.toLowerCase();
  try {
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          name: parsed.data.name,
          passwordHash: hashPassword(parsed.data.password),
          role: parsed.data.role,
        },
        select: { id: true, email: true, name: true, role: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: admin.id,
          action: "user.created",
          entityType: "user",
          entityId: created.id,
          details: { email, role: created.role },
        },
      });
      return created;
    });
    return Response.json(user, { status: 201 });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      return Response.json({ error: "An account with this email already exists." }, { status: 409 });
    }
    throw error;
  }
}
