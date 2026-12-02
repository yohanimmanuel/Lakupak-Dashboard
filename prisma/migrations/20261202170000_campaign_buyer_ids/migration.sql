-- Which clients see a published campaign. An empty list means every client of the store.
ALTER TABLE "MarketplaceHomeOffer" ADD COLUMN IF NOT EXISTS "buyerIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
