import { PrismaClient, UserRole } from "@prisma/client";
import { loadEnvConfig } from "@next/env";
import { hashPassword } from "../src/lib/password";
import { MIN_PASSWORD_LENGTH } from "../src/lib/password-policy";

loadEnvConfig(process.cwd());

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least ${MIN_PASSWORD_LENGTH} characters in .env.`);
  }
  const existing = await prisma.user.findFirst({ where: { role: UserRole.super_admin } });
  if (existing) throw new Error("A super_admin already exists; bootstrap is only allowed once.");

  await prisma.user.upsert({
    where: { email },
    create: { email, passwordHash: hashPassword(password), role: UserRole.super_admin, name: "Super Admin" },
    update: { passwordHash: hashPassword(password), role: UserRole.super_admin },
  });
  console.log(`Bootstrapped super_admin ${email}. Remove ADMIN_EMAIL and ADMIN_PASSWORD from .env after confirming sign-in.`);
}

main()
  .catch((error: unknown) => {
    console.error("Could not bootstrap administrator:", error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
