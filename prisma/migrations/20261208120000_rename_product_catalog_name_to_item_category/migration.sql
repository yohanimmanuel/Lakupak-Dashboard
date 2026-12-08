-- Rename Product.catalogName → itemCategory (preserve existing values).
ALTER TABLE "Product" RENAME COLUMN "catalogName" TO "itemCategory";
