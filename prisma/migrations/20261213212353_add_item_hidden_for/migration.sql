-- CreateTable
CREATE TABLE "item_hidden_for" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "itemId" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "item_hidden_for_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "items" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "item_hidden_for_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "item_hidden_for_id_key" ON "item_hidden_for"("id");

-- CreateIndex
CREATE INDEX "item_hidden_for_itemId_idx" ON "item_hidden_for"("itemId");

-- CreateIndex
CREATE INDEX "item_hidden_for_userId_idx" ON "item_hidden_for"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "item_hidden_for_itemId_userId_key" ON "item_hidden_for"("itemId", "userId");
