import { PrismaClient, UserRole } from "@prisma/client";

const prisma = new PrismaClient();

const catalog = [
  {
    slug: "mtn",
    name: "MTN",
    brand: "#f6c445",
    sortOrder: 1,
    products: [
      { code: "MTN-1GB", name: "1 GB", kind: "data", amount: "1 GB", price: "5.00" },
      { code: "MTN-2GB", name: "2 GB", kind: "data", amount: "2 GB", price: "9.00" },
      { code: "MTN-5GB", name: "5 GB", kind: "data", amount: "5 GB", price: "20.00" },
      { code: "MTN-AFA", name: "AFA Registration", kind: "afa", amount: null, price: "10.00" },
    ],
  },
  {
    slug: "telecel",
    name: "Telecel",
    brand: "#e34c58",
    sortOrder: 2,
    products: [
      { code: "TELECEL-1GB", name: "1 GB", kind: "data", amount: "1 GB", price: "4.50" },
      { code: "TELECEL-2GB", name: "2 GB", kind: "data", amount: "2 GB", price: "8.50" },
      { code: "TELECEL-5GB", name: "5 GB", kind: "data", amount: "5 GB", price: "19.00" },
    ],
  },
  {
    slug: "airteltigo",
    name: "AirtelTigo",
    brand: "#e64e70",
    sortOrder: 3,
    products: [
      { code: "AT-1GB", name: "1 GB", kind: "data", amount: "1 GB", price: "4.50" },
      { code: "AT-2GB", name: "2 GB", kind: "data", amount: "2 GB", price: "8.50" },
      { code: "AT-5GB", name: "5 GB", kind: "data", amount: "5 GB", price: "19.00" },
    ],
  },
] as const;

async function seed() {
  for (const entry of catalog) {
    const network = await prisma.network.upsert({
      where: { slug: entry.slug },
      create: { slug: entry.slug, name: entry.name, brand: entry.brand, sortOrder: entry.sortOrder },
      update: { name: entry.name, brand: entry.brand, sortOrder: entry.sortOrder, active: true },
    });

    for (const item of entry.products) {
      const product = await prisma.product.upsert({
        where: { code: item.code },
        create: {
          networkId: network.id,
          code: item.code,
          name: item.name,
          kind: item.kind,
          dataAmount: item.amount,
          retailPrice: item.price,
          afaFields: item.kind === "afa"
            ? ["fullName", "ghanaCardNumber", "dateOfBirth", "location", "region", "occupation"]
            : undefined,
        },
        update: {
          networkId: network.id,
          name: item.name,
          kind: item.kind,
          dataAmount: item.amount,
          retailPrice: item.price,
          afaFields: item.kind === "afa"
            ? ["fullName", "ghanaCardNumber", "dateOfBirth", "location", "region", "occupation"]
            : undefined,
          active: true,
        },
      });
      for (const [role, multiplier] of [[UserRole.agent, 0.94], [UserRole.b2b, 0.9]] as const) {
        const price = (Number(item.price) * multiplier).toFixed(2);
        await prisma.tierPrice.upsert({
          where: { productId_role: { productId: product.id, role } },
          create: { productId: product.id, role, price },
          update: { price },
        });
      }
    }
    if (entry.slug !== "mtn") {
      await prisma.product.updateMany({
        where: { networkId: network.id, kind: "afa" },
        data: { active: false },
      });
    }
  }
}

seed()
  .catch((error: unknown) => {
    console.error("Could not seed catalog:", error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
