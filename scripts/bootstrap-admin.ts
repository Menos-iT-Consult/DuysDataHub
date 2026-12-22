import { PrismaClient, UserRole } from "@prisma/client";
import { hashPassword } from "../src/lib/password";

const prisma = new PrismaClient();

async function main() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !password || password.length < 14) {
    throw new Error("Set BOOTSTRAP_ADMIN_EMAIL and a BOOTSTRAP_ADMIN_PASSWORD of at least 14 characters.");
  }
  const existing = await prisma.user.findFirst({ where: { role: UserRole.super_admin } });
  if (existing) throw new Error("A super_admin already exists; bootstrap is only allowed once.");

  await prisma.user.upsert({
    where: { email },
    create: { email, passwordHash: hashPassword(password), role: UserRole.super_admin, name: "Super Admin" },
    update: { passwordHash: hashPassword(password), role: UserRole.super_admin },
  });
  console.log(`Bootstrapped super_admin ${email}. Remove the bootstrap credentials from the environment.`);
}

main()
  .catch((error: unknown) => {
    console.error("Could not bootstrap administrator:", error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
