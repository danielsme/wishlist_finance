-- CreateTable
CREATE TABLE "finance_list" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_list_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "finance_list_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "finance_member" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "listId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "percentage" REAL NOT NULL DEFAULT 0,
    CONSTRAINT "finance_member_listId_fkey" FOREIGN KEY ("listId") REFERENCES "finance_list" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "finance_member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "finance_item" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "listId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" INTEGER NOT NULL DEFAULT 0,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "paidById" TEXT NOT NULL,
    "addedById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_item_listId_fkey" FOREIGN KEY ("listId") REFERENCES "finance_list" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "finance_item_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "finance_item_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "finance_list_id_key" ON "finance_list"("id");

-- CreateIndex
CREATE INDEX "finance_list_ownerId_idx" ON "finance_list"("ownerId");

-- CreateIndex
CREATE INDEX "finance_list_groupId_idx" ON "finance_list"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "finance_member_id_key" ON "finance_member"("id");

-- CreateIndex
CREATE INDEX "finance_member_listId_idx" ON "finance_member"("listId");

-- CreateIndex
CREATE INDEX "finance_member_userId_idx" ON "finance_member"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "finance_member_listId_userId_key" ON "finance_member"("listId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "finance_item_id_key" ON "finance_item"("id");

-- CreateIndex
CREATE INDEX "finance_item_listId_idx" ON "finance_item"("listId");

-- CreateIndex
CREATE INDEX "finance_item_paidById_idx" ON "finance_item"("paidById");
