BEGIN;

CREATE TABLE "BulkOrderBatch" (
  "id" TEXT NOT NULL,
  "ref" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "totalAmount" DECIMAL(12,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BulkOrderBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BulkOrderBatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BulkOrderBatch_ref_key" ON "BulkOrderBatch"("ref");
CREATE UNIQUE INDEX "BulkOrderBatch_userId_idempotencyKey_key" ON "BulkOrderBatch"("userId","idempotencyKey");
CREATE INDEX "BulkOrderBatch_userId_createdAt_idx" ON "BulkOrderBatch"("userId","createdAt");

ALTER TABLE "Order"
  ADD COLUMN "bulkBatchId" TEXT,
  ADD COLUMN "bulkIndex" INTEGER;
ALTER TABLE "Order"
  ADD CONSTRAINT "Order_bulkBatchId_fkey" FOREIGN KEY ("bulkBatchId") REFERENCES "BulkOrderBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Order_bulkBatchId_bulkIndex_key" ON "Order"("bulkBatchId","bulkIndex");

COMMIT;
