CREATE TYPE "LandingItemKind" AS ENUM ('BANNER', 'GALLERY');

CREATE TABLE "AdminUser" (
  "id" TEXT NOT NULL PRIMARY KEY, "email" TEXT NOT NULL UNIQUE,
  "passwordHash" TEXT NOT NULL, "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdminUser_email_lowercase_check" CHECK ("email" = lower("email"))
);
CREATE TABLE "Session" (
  "id" TEXT NOT NULL PRIMARY KEY, "tokenHash" TEXT NOT NULL UNIQUE, "adminId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Session_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "Session_adminId_expiresAt_idx" ON "Session"("adminId", "expiresAt");
CREATE TABLE "LoginLimit" (
  "key" TEXT NOT NULL PRIMARY KEY, "count" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "LoginLimit_count_check" CHECK ("count" >= 0)
);
CREATE INDEX "LoginLimit_expiresAt_idx" ON "LoginLimit"("expiresAt");
CREATE TABLE "Asset" (
  "id" TEXT NOT NULL PRIMARY KEY, "key" TEXT NOT NULL UNIQUE,
  "mime" TEXT NOT NULL DEFAULT 'image/webp', "width" INTEGER NOT NULL, "height" INTEGER NOT NULL,
  "byteSize" INTEGER NOT NULL, "deletingAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Asset_mime_check" CHECK ("mime" = 'image/webp'),
  CONSTRAINT "Asset_dimensions_check" CHECK ("width" > 0 AND "height" > 0 AND "byteSize" > 0)
);

CREATE TABLE "Category" (
  "id" TEXT NOT NULL PRIMARY KEY, "draftRevisionId" TEXT UNIQUE, "publishedRevisionId" TEXT UNIQUE,
  "draftVersion" INTEGER NOT NULL DEFAULT 0, "publishedDraftVersion" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "CategoryRevision" (
  "id" TEXT NOT NULL PRIMARY KEY, "categoryId" TEXT NOT NULL, "name" TEXT NOT NULL, "description" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CategoryRevision_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CategoryRevision_id_categoryId_key" ON "CategoryRevision"("id", "categoryId");
CREATE INDEX "CategoryRevision_categoryId_idx" ON "CategoryRevision"("categoryId");
ALTER TABLE "Category" ADD CONSTRAINT "Category_draftRevisionId_fkey" FOREIGN KEY ("draftRevisionId") REFERENCES "CategoryRevision"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "Category" ADD CONSTRAINT "Category_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "CategoryRevision"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "Category" ADD CONSTRAINT "Category_draft_owner_fkey" FOREIGN KEY ("draftRevisionId", "id") REFERENCES "CategoryRevision"("id", "categoryId") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "Category" ADD CONSTRAINT "Category_published_owner_fkey" FOREIGN KEY ("publishedRevisionId", "id") REFERENCES "CategoryRevision"("id", "categoryId") ON DELETE NO ACTION ON UPDATE CASCADE;

CREATE TABLE "Product" (
  "id" TEXT NOT NULL PRIMARY KEY, "draftRevisionId" TEXT UNIQUE, "publishedRevisionId" TEXT UNIQUE,
  "draftVersion" INTEGER NOT NULL DEFAULT 0, "publishedDraftVersion" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "ProductRevision" (
  "id" TEXT NOT NULL PRIMARY KEY, "productId" TEXT NOT NULL, "name" TEXT NOT NULL, "description" TEXT NOT NULL,
  "priceIdr" INTEGER NOT NULL, "available" BOOLEAN NOT NULL DEFAULT true, "featured" BOOLEAN NOT NULL DEFAULT false,
  "categoryId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductRevision_priceIdr_check" CHECK ("priceIdr" >= 0),
  CONSTRAINT "ProductRevision_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ProductRevision_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductRevision_id_productId_key" ON "ProductRevision"("id", "productId");
CREATE INDEX "ProductRevision_productId_idx" ON "ProductRevision"("productId");
CREATE INDEX "ProductRevision_categoryId_idx" ON "ProductRevision"("categoryId");
CREATE INDEX "ProductRevision_featured_available_idx" ON "ProductRevision"("featured", "available");
ALTER TABLE "Product" ADD CONSTRAINT "Product_draftRevisionId_fkey" FOREIGN KEY ("draftRevisionId") REFERENCES "ProductRevision"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "ProductRevision"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_draft_owner_fkey" FOREIGN KEY ("draftRevisionId", "id") REFERENCES "ProductRevision"("id", "productId") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_published_owner_fkey" FOREIGN KEY ("publishedRevisionId", "id") REFERENCES "ProductRevision"("id", "productId") ON DELETE NO ACTION ON UPDATE CASCADE;
CREATE TABLE "ProductRevisionImage" (
  "id" TEXT NOT NULL PRIMARY KEY, "productRevisionId" TEXT NOT NULL, "assetId" TEXT NOT NULL, "position" INTEGER NOT NULL,
  CONSTRAINT "ProductRevisionImage_position_check" CHECK ("position" >= 0),
  CONSTRAINT "ProductRevisionImage_productRevisionId_fkey" FOREIGN KEY ("productRevisionId") REFERENCES "ProductRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ProductRevisionImage_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductRevisionImage_productRevisionId_position_key" ON "ProductRevisionImage"("productRevisionId", "position");
CREATE INDEX "ProductRevisionImage_assetId_idx" ON "ProductRevisionImage"("assetId");

CREATE TABLE "Store" (
  "id" TEXT NOT NULL DEFAULT 'store' PRIMARY KEY, "draftRevisionId" TEXT UNIQUE, "publishedRevisionId" TEXT UNIQUE,
  "draftVersion" INTEGER NOT NULL DEFAULT 0, "publishedDraftVersion" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Store_singleton_check" CHECK ("id" = 'store')
);
CREATE TABLE "StoreRevision" (
  "id" TEXT NOT NULL PRIMARY KEY, "storeId" TEXT NOT NULL, "name" TEXT NOT NULL, "description" TEXT NOT NULL,
  "address" TEXT NOT NULL, "openingHours" TEXT NOT NULL, "whatsapp" TEXT NOT NULL,
  "instagramUrl" TEXT, "facebookUrl" TEXT, "tiktokUrl" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StoreRevision_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StoreRevision_id_storeId_key" ON "StoreRevision"("id", "storeId");
CREATE INDEX "StoreRevision_storeId_idx" ON "StoreRevision"("storeId");
ALTER TABLE "Store" ADD CONSTRAINT "Store_draftRevisionId_fkey" FOREIGN KEY ("draftRevisionId") REFERENCES "StoreRevision"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "Store" ADD CONSTRAINT "Store_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "StoreRevision"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "Store" ADD CONSTRAINT "Store_draft_owner_fkey" FOREIGN KEY ("draftRevisionId", "id") REFERENCES "StoreRevision"("id", "storeId") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "Store" ADD CONSTRAINT "Store_published_owner_fkey" FOREIGN KEY ("publishedRevisionId", "id") REFERENCES "StoreRevision"("id", "storeId") ON DELETE NO ACTION ON UPDATE CASCADE;

CREATE TABLE "LandingItem" (
  "id" TEXT NOT NULL PRIMARY KEY, "kind" "LandingItemKind" NOT NULL,
  "draftRevisionId" TEXT UNIQUE, "publishedRevisionId" TEXT UNIQUE,
  "draftVersion" INTEGER NOT NULL DEFAULT 0, "publishedDraftVersion" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "LandingItem_kind_idx" ON "LandingItem"("kind");
CREATE TABLE "LandingItemRevision" (
  "id" TEXT NOT NULL PRIMARY KEY, "landingItemId" TEXT NOT NULL, "assetId" TEXT NOT NULL,
  "alt" TEXT NOT NULL, "position" INTEGER NOT NULL, "caption" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LandingItemRevision_alt_check" CHECK (length(trim("alt")) > 0),
  CONSTRAINT "LandingItemRevision_position_check" CHECK ("position" >= 0),
  CONSTRAINT "LandingItemRevision_landingItemId_fkey" FOREIGN KEY ("landingItemId") REFERENCES "LandingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LandingItemRevision_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "LandingItemRevision_id_landingItemId_key" ON "LandingItemRevision"("id", "landingItemId");
CREATE INDEX "LandingItemRevision_landingItemId_idx" ON "LandingItemRevision"("landingItemId");
CREATE INDEX "LandingItemRevision_assetId_idx" ON "LandingItemRevision"("assetId");
ALTER TABLE "LandingItem" ADD CONSTRAINT "LandingItem_draftRevisionId_fkey" FOREIGN KEY ("draftRevisionId") REFERENCES "LandingItemRevision"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "LandingItem" ADD CONSTRAINT "LandingItem_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "LandingItemRevision"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "LandingItem" ADD CONSTRAINT "LandingItem_draft_owner_fkey" FOREIGN KEY ("draftRevisionId", "id") REFERENCES "LandingItemRevision"("id", "landingItemId") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "LandingItem" ADD CONSTRAINT "LandingItem_published_owner_fkey" FOREIGN KEY ("publishedRevisionId", "id") REFERENCES "LandingItemRevision"("id", "landingItemId") ON DELETE NO ACTION ON UPDATE CASCADE;
