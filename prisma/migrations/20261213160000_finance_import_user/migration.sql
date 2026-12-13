-- AlterTable
ALTER TABLE "finance_list" ADD COLUMN "importUserId" TEXT REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "finance_list_importUserId_idx" ON "finance_list"("importUserId");
