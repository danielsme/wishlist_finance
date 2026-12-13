-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

-- Snapshot the old "import from user" selection before rebuilding the table.
CREATE TABLE "_finance_import_old" AS
SELECT "id" AS "listId", "importUserId" AS "importUserId", "groupId" AS "groupId"
FROM "finance_list";

-- Map each finance list to the wishlist (list) it should import from, preferring the list whose
-- name matches the imported user's name, then falling back to any list owned by that user in the
-- same group. Implemented with plain joins/GROUP BY to stay compatible with the migration engine.
CREATE TABLE "_finance_import_map" ("listId" TEXT NOT NULL PRIMARY KEY, "importListId" TEXT);

-- Pass 1: exact name match between the imported user and a list they own in the same group.
INSERT INTO "_finance_import_map" ("listId", "importListId")
SELECT o."listId", MIN(l."id")
FROM "_finance_import_old" o
JOIN "user" u ON u."id" = o."importUserId"
JOIN "list" l ON l."ownerId" = o."importUserId" AND l."groupId" = o."groupId" AND l."name" = u."name"
GROUP BY o."listId";

-- Pass 2: fallback to any list owned by that user in the same group.
INSERT INTO "_finance_import_map" ("listId", "importListId")
SELECT o."listId", MIN(l."id")
FROM "_finance_import_old" o
JOIN "list" l ON l."ownerId" = o."importUserId" AND l."groupId" = o."groupId"
WHERE o."listId" NOT IN (SELECT "listId" FROM "_finance_import_map")
GROUP BY o."listId";

CREATE TABLE "new_finance_list" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "importListId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_list_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "finance_list_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "finance_list_importListId_fkey" FOREIGN KEY ("importListId") REFERENCES "list" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_finance_list" ("createdAt", "currency", "groupId", "id", "importListId", "name", "ownerId")
SELECT f."createdAt", f."currency", f."groupId", f."id", m."importListId", f."name", f."ownerId"
FROM "finance_list" f
LEFT JOIN "_finance_import_map" m ON m."listId" = f."id";
DROP TABLE "finance_list";
ALTER TABLE "new_finance_list" RENAME TO "finance_list";
CREATE UNIQUE INDEX "finance_list_id_key" ON "finance_list"("id");
CREATE INDEX "finance_list_ownerId_idx" ON "finance_list"("ownerId");
CREATE INDEX "finance_list_groupId_idx" ON "finance_list"("groupId");
CREATE INDEX "finance_list_importListId_idx" ON "finance_list"("importListId");
CREATE TABLE "new_finance_member" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "listId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT,
    "percentage" REAL NOT NULL DEFAULT 0,
    CONSTRAINT "finance_member_listId_fkey" FOREIGN KEY ("listId") REFERENCES "finance_list" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "finance_member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_finance_member" ("id", "listId", "percentage", "userId") SELECT "id", "listId", "percentage", "userId" FROM "finance_member";
DROP TABLE "finance_member";
ALTER TABLE "new_finance_member" RENAME TO "finance_member";
CREATE UNIQUE INDEX "finance_member_id_key" ON "finance_member"("id");
CREATE INDEX "finance_member_listId_idx" ON "finance_member"("listId");
CREATE INDEX "finance_member_userId_idx" ON "finance_member"("userId");
CREATE UNIQUE INDEX "finance_member_listId_userId_key" ON "finance_member"("listId", "userId");

DROP TABLE "_finance_import_map";
DROP TABLE "_finance_import_old";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
