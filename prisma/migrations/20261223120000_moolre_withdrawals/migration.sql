BEGIN;

CREATE TYPE "ResellerWithdrawalStatus" AS ENUM (
  'requested',
  'processing',
  'paid',
  'failed',
  'rejected',
  'reversed'
);

ALTER TABLE "Order"
  ADD COLUMN "paymentOtpVerified" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "ResellerWithdrawal" (
  "id" TEXT NOT NULL,
  "resellerId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "channel" TEXT NOT NULL,
  "receiver" TEXT NOT NULL,
  "receiverName" TEXT NOT NULL,
  "status" "ResellerWithdrawalStatus" NOT NULL DEFAULT 'requested',
  "externalRef" TEXT,
  "transactionId" TEXT,
  "failureReason" TEXT,
  "approvedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ResellerWithdrawal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ResellerWithdrawal_resellerId_fkey"
    FOREIGN KEY ("resellerId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ResellerWithdrawal_externalRef_key" ON "ResellerWithdrawal"("externalRef");
CREATE INDEX "ResellerWithdrawal_resellerId_createdAt_idx" ON "ResellerWithdrawal"("resellerId","createdAt");
CREATE INDEX "ResellerWithdrawal_status_createdAt_idx" ON "ResellerWithdrawal"("status","createdAt");

CREATE TABLE "PlatformSetting" (
  "key" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);

INSERT INTO "PlatformSetting" ("key", "value", "updatedAt")
VALUES ('reseller_withdrawal_minimum_ghs', '1.00', CURRENT_TIMESTAMP);

COMMIT;
