ALTER TABLE "CategoryRevision" ADD COLUMN "retiredAt" TIMESTAMP(3);
ALTER TABLE "ProductRevision" ADD COLUMN "retiredAt" TIMESTAMP(3);
ALTER TABLE "StoreRevision" ADD COLUMN "retiredAt" TIMESTAMP(3);
ALTER TABLE "LandingItemRevision" ADD COLUMN "retiredAt" TIMESTAMP(3);

UPDATE "CategoryRevision" r SET "retiredAt" = CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "Category" e WHERE e."draftRevisionId" = r."id" OR e."publishedRevisionId" = r."id");
UPDATE "ProductRevision" r SET "retiredAt" = CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "Product" e WHERE e."draftRevisionId" = r."id" OR e."publishedRevisionId" = r."id");
UPDATE "StoreRevision" r SET "retiredAt" = CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "Store" e WHERE e."draftRevisionId" = r."id" OR e."publishedRevisionId" = r."id");
UPDATE "LandingItemRevision" r SET "retiredAt" = CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "LandingItem" e WHERE e."draftRevisionId" = r."id" OR e."publishedRevisionId" = r."id");
