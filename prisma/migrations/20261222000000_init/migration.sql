BEGIN;

CREATE TYPE "UserRole" AS ENUM ('agent', 'b2b', 'ops_admin', 'super_admin');
CREATE TYPE "ProductKind" AS ENUM ('data', 'afa');
CREATE TYPE "OrderStatus" AS ENUM ('created', 'pending_payment', 'paid', 'wallet_reserved', 'dispatching', 'delivered', 'failed_dispatch', 'cancelled');
CREATE TYPE "JobStatus" AS ENUM ('pending', 'processing', 'succeeded', 'dead_letter');

CREATE TABLE "User" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "name" TEXT,
  "passwordHash" TEXT,
  "role" "UserRole" NOT NULL DEFAULT 'agent',
  "walletBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

CREATE TABLE "Network" (
  "id" TEXT NOT NULL, "slug" TEXT NOT NULL, "name" TEXT NOT NULL, "brand" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true, "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Network_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Network_slug_key" ON "Network"("slug");

CREATE TABLE "Product" (
  "id" TEXT NOT NULL, "networkId" TEXT NOT NULL, "code" TEXT NOT NULL, "name" TEXT NOT NULL,
  "kind" "ProductKind" NOT NULL, "description" TEXT, "dataAmount" TEXT,
  "retailPrice" DECIMAL(12,2) NOT NULL, "active" BOOLEAN NOT NULL DEFAULT true,
  "providerProductCode" TEXT, "afaFields" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Product_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Product_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "Network"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Product_code_key" ON "Product"("code");
CREATE INDEX "Product_networkId_kind_active_idx" ON "Product"("networkId","kind","active");

CREATE TABLE "TierPrice" (
  "id" TEXT NOT NULL, "productId" TEXT NOT NULL, "role" "UserRole" NOT NULL, "price" DECIMAL(12,2) NOT NULL,
  CONSTRAINT "TierPrice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TierPrice_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TierPrice_productId_role_key" ON "TierPrice"("productId","role");

CREATE TABLE "Order" (
  "id" TEXT NOT NULL, "ref" TEXT NOT NULL, "userId" TEXT, "productId" TEXT NOT NULL,
  "status" "OrderStatus" NOT NULL DEFAULT 'created', "recipientMsisdn" TEXT, "afaDetails" JSONB,
  "price" DECIMAL(12,2) NOT NULL, "currency" TEXT NOT NULL DEFAULT 'GHS',
  "paymentMethod" TEXT, "paymentReference" TEXT, "idempotencyKey" TEXT,
  "nonRefundableAck" BOOLEAN NOT NULL DEFAULT false, "providerRef" TEXT, "failureReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Order_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Order_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Order_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Order_ref_key" ON "Order"("ref");
CREATE UNIQUE INDEX "Order_paymentReference_key" ON "Order"("paymentReference");
CREATE UNIQUE INDEX "Order_providerRef_key" ON "Order"("providerRef");
CREATE UNIQUE INDEX "Order_userId_idempotencyKey_key" ON "Order"("userId","idempotencyKey");
CREATE INDEX "Order_recipientMsisdn_createdAt_idx" ON "Order"("recipientMsisdn","createdAt");
CREATE INDEX "Order_status_createdAt_idx" ON "Order"("status","createdAt");

CREATE TABLE "WalletLedgerEntry" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "amount" DECIMAL(12,2) NOT NULL, "kind" TEXT NOT NULL,
  "reference" TEXT NOT NULL, "description" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WalletLedgerEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WalletLedgerEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "WalletLedgerEntry_reference_key" ON "WalletLedgerEntry"("reference");
CREATE INDEX "WalletLedgerEntry_userId_createdAt_idx" ON "WalletLedgerEntry"("userId","createdAt");

CREATE TABLE "ApiKey" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "name" TEXT NOT NULL, "prefix" TEXT NOT NULL,
  "secretHash" TEXT NOT NULL, "scopes" TEXT[] NOT NULL, "ipAllowlist" TEXT[] NOT NULL, "active" BOOLEAN NOT NULL DEFAULT true,
  "lastUsedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ApiKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ApiKey_prefix_key" ON "ApiKey"("prefix");
CREATE UNIQUE INDEX "ApiKey_secretHash_key" ON "ApiKey"("secretHash");
CREATE INDEX "ApiKey_userId_active_idx" ON "ApiKey"("userId","active");

CREATE TABLE "ProviderEvent" (
  "id" TEXT NOT NULL, "provider" TEXT NOT NULL, "eventId" TEXT NOT NULL, "orderRef" TEXT,
  "eventType" TEXT NOT NULL, "payload" JSONB NOT NULL, "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProviderEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProviderEvent_provider_eventId_key" ON "ProviderEvent"("provider","eventId");

CREATE TABLE "Job" (
  "id" TEXT NOT NULL, "type" TEXT NOT NULL, "key" TEXT NOT NULL, "payload" JSONB NOT NULL,
  "status" "JobStatus" NOT NULL DEFAULT 'pending', "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 8, "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt" TIMESTAMP(3), "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Job_key_key" ON "Job"("key");
CREATE INDEX "Job_status_availableAt_idx" ON "Job"("status","availableAt");

CREATE TABLE "OutboundWebhook" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "url" TEXT NOT NULL, "secretEncrypted" TEXT NOT NULL,
  "events" TEXT[] NOT NULL, "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OutboundWebhook_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OutboundWebhook_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "WebhookDelivery" (
  "id" TEXT NOT NULL, "endpointId" TEXT NOT NULL, "eventKey" TEXT NOT NULL, "event" TEXT NOT NULL,
  "payload" JSONB NOT NULL, "statusCode" INTEGER, "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttempt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "lastError" TEXT,
  "deliveredAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WebhookDelivery_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WebhookDelivery_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "OutboundWebhook"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "WebhookDelivery_endpointId_eventKey_key" ON "WebhookDelivery"("endpointId","eventKey");
CREATE INDEX "WebhookDelivery_deliveredAt_nextAttempt_idx" ON "WebhookDelivery"("deliveredAt","nextAttempt");

CREATE TABLE "AuditLog" (
  "id" TEXT NOT NULL, "actorId" TEXT, "action" TEXT NOT NULL, "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL, "details" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType","entityId","createdAt");

CREATE TABLE "RateLimitBucket" (
  "key" TEXT NOT NULL, "count" INTEGER NOT NULL DEFAULT 0,
  "windowStart" TIMESTAMP(3) NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

CREATE OR REPLACE FUNCTION prevent_wallet_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'wallet ledger entries are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER prevent_wallet_ledger_update
BEFORE UPDATE OR DELETE ON "WalletLedgerEntry"
FOR EACH ROW EXECUTE FUNCTION prevent_wallet_ledger_mutation();

CREATE OR REPLACE FUNCTION validate_order_transition()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."status" IS DISTINCT FROM NEW."status" THEN
    IF NOT (
      (OLD."status" = 'created' AND NEW."status" IN ('pending_payment','wallet_reserved','cancelled')) OR
      (OLD."status" = 'pending_payment' AND NEW."status" IN ('paid','cancelled')) OR
      (OLD."status" = 'paid' AND NEW."status" = 'dispatching') OR
      (OLD."status" = 'wallet_reserved' AND NEW."status" = 'dispatching') OR
      (OLD."status" = 'dispatching' AND NEW."status" IN ('delivered','failed_dispatch')) OR
      (OLD."status" = 'failed_dispatch' AND NEW."status" = 'dispatching')
    ) THEN
      RAISE EXCEPTION 'invalid order transition: % -> %', OLD."status", NEW."status";
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER validate_order_status_transition
BEFORE UPDATE OF "status" ON "Order"
FOR EACH ROW EXECUTE FUNCTION validate_order_transition();

COMMIT;
