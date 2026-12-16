-- OfferUsageTracking.offerId stores Offer.id (the internal primary key) in
-- trackFlatOfferUsage. The previous policy compared it only to Offer.offerId
-- (the external identifier), rejecting legitimate distributor order writes.
--
-- Preserve distributor tenancy and the existing Marketplace self-access rule.
-- Support historical rows keyed by the external offerId as well.
DROP POLICY IF EXISTS "laku_app_offer_usage_tenant" ON "OfferUsageTracking";

CREATE POLICY "laku_app_offer_usage_tenant" ON "OfferUsageTracking"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
          AND EXISTS (
            SELECT 1 FROM "Offer" o
            WHERE (o.id = "OfferUsageTracking"."offerId"
                   OR o."offerId" = "OfferUsageTracking"."offerId")
              AND o."userId" = NULLIF(current_setting('app.user_id', true), '')::int
          )
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "marketplaceUserId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
          AND EXISTS (
            SELECT 1 FROM "Offer" o
            WHERE (o.id = "OfferUsageTracking"."offerId"
                   OR o."offerId" = "OfferUsageTracking"."offerId")
              AND o."userId" = NULLIF(current_setting('app.user_id', true), '')::int
          )
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "marketplaceUserId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
      )
    )
  );
