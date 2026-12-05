-- Preserve the order of variation-list rows independently of SKU and identity.
ALTER TABLE "VariantOption" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;

-- Existing catalogs retain their previous ID-ascending order on first deployment.
WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "productId" ORDER BY "id") - 1 AS "row_position"
  FROM "VariantOption"
)
UPDATE "VariantOption" AS option
SET "position" = ranked."row_position"
FROM ranked
WHERE option."id" = ranked."id";

CREATE INDEX "VariantOption_productId_position_idx" ON "VariantOption"("productId", "position");
