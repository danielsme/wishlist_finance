-- CreateTable
CREATE TABLE "gift_target" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT,
    "targetAmount" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "listId" TEXT,
    CONSTRAINT "gift_target_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "gift_target_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "gift_target_listId_fkey" FOREIGN KEY ("listId") REFERENCES "finance_list" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "gift_target_id_key" ON "gift_target"("id");

-- CreateIndex
CREATE UNIQUE INDEX "gift_target_listId_key" ON "gift_target"("listId");

-- CreateIndex
CREATE INDEX "gift_target_groupId_idx" ON "gift_target"("groupId");

-- CreateIndex
CREATE INDEX "gift_target_userId_idx" ON "gift_target"("userId");
