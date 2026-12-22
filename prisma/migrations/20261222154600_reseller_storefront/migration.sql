BEGIN;

ALTER TABLE "User"
  ADD COLUMN "username" TEXT,
  ADD COLUMN "storeName" TEXT,
  ADD COLUMN "storeSlug" TEXT;
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE UNIQUE INDEX "User_storeSlug_key" ON "User"("storeSlug");

ALTER TABLE "Order"
  ADD COLUMN "storeOwnerId" TEXT,
  ADD COLUMN "storefrontSlug" TEXT,
  ADD COLUMN "resellerCost" DECIMAL(12,2);
ALTER TABLE "Order"
  ADD CONSTRAINT "Order_storeOwnerId_fkey"
  FOREIGN KEY ("storeOwnerId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Order_storeOwnerId_createdAt_idx" ON "Order"("storeOwnerId","createdAt");

CREATE TABLE "StoreProductPrice" (
  "id" TEXT NOT NULL,
  "resellerId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "price" DECIMAL(12,2) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StoreProductPrice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StoreProductPrice_resellerId_fkey" FOREIGN KEY ("resellerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StoreProductPrice_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StoreProductPrice_resellerId_productId_key" ON "StoreProductPrice"("resellerId","productId");
CREATE INDEX "StoreProductPrice_productId_idx" ON "StoreProductPrice"("productId");

CREATE TABLE "ResellerEarning" (
  "id" TEXT NOT NULL,
  "resellerId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ResellerEarning_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ResellerEarning_resellerId_fkey" FOREIGN KEY ("resellerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ResellerEarning_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ResellerEarning_orderId_key" ON "ResellerEarning"("orderId");
CREATE INDEX "ResellerEarning_resellerId_createdAt_idx" ON "ResellerEarning"("resellerId","createdAt");

CREATE OR REPLACE FUNCTION prevent_reseller_earning_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'reseller earnings are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER prevent_reseller_earning_update
BEFORE UPDATE OR DELETE ON "ResellerEarning"
FOR EACH ROW EXECUTE FUNCTION prevent_reseller_earning_mutation();

COMMIT;
