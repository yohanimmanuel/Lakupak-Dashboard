-- A salesman can save favourites, recently viewed products, and search history
-- without a MarketplaceUser row.
ALTER TABLE "UserActivity" ADD COLUMN "salesLoginId" INTEGER;
ALTER TABLE "UserActivity" ALTER COLUMN "userId" DROP NOT NULL;
CREATE INDEX "UserActivity_salesLoginId_activityType_idx"
  ON "UserActivity"("salesLoginId", "activityType");

ALTER TABLE "SearchHistory" ADD COLUMN "salesLoginId" INTEGER;
ALTER TABLE "SearchHistory" ALTER COLUMN "userId" DROP NOT NULL;
CREATE INDEX "SearchHistory_salesLoginId_updatedAt_idx"
  ON "SearchHistory"("salesLoginId", "updatedAt");
CREATE UNIQUE INDEX "SearchHistory_salesLoginId_query_key"
  ON "SearchHistory"("salesLoginId", "query");

-- Child rows with an empty marketplace user were blocked by RLS.
DROP POLICY IF EXISTS "Marketplace users can manage own activities" ON "UserActivity";
CREATE POLICY "Marketplace users can manage own activities"
  ON "UserActivity" FOR ALL
  USING ("userId" IS NOT NULL OR "salesLoginId" IS NOT NULL)
  WITH CHECK ("userId" IS NOT NULL OR "salesLoginId" IS NOT NULL);

DROP POLICY IF EXISTS "Marketplace users can manage own search history" ON "SearchHistory";
CREATE POLICY "Marketplace users can manage own search history"
  ON "SearchHistory" FOR ALL
  USING ("userId" IS NOT NULL OR "salesLoginId" IS NOT NULL)
  WITH CHECK ("userId" IS NOT NULL OR "salesLoginId" IS NOT NULL);
