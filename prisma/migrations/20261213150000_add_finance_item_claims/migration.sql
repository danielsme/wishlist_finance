-- AlterTable
ALTER TABLE "finance_item" ADD COLUMN "originalPrice" INTEGER;
ALTER TABLE "finance_item" ADD COLUMN "originalCurrency" TEXT;
ALTER TABLE "finance_item" ADD COLUMN "url" TEXT;
ALTER TABLE "finance_item" ADD COLUMN "itemId" INTEGER;
ALTER TABLE "finance_item" ADD COLUMN "claimId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "finance_item_listId_claimId_key" ON "finance_item"("listId", "claimId");
