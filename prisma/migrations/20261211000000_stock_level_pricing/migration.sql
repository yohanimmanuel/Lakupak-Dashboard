ALTER TABLE "Product" ADD COLUMN "differentStockLevelPrices" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "VariantOption" ADD COLUMN "stockLevelPrices" JSONB;
