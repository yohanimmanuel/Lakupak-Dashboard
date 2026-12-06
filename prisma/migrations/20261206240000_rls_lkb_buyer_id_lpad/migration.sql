-- Match LKB-<8-digit padded marketplaceUserId>-<distributorId> buyer ids
-- (buildMobileBuyerId). Unpadded app.user_id made marketplace Order/Buyer policies miss.

DROP POLICY IF EXISTS "laku_app_order_tenant" ON "Order";
CREATE POLICY "laku_app_order_tenant" ON "Order"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') = 'dashboard'
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "buyerId" IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM "Buyer" b
            WHERE b."buyerId" = "Order"."buyerId"
              AND b."userId" = "Order"."userId"
              AND lower(b.status) = 'active'
              AND b."buyerId" LIKE (
                'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0') || '-%'
              )
          )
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
          COALESCE(current_setting('app.principal_type', true), 'dashboard') = 'dashboard'
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "buyerId" IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM "Buyer" b
            WHERE b."buyerId" = "Order"."buyerId"
              AND b."userId" = "Order"."userId"
              AND lower(b.status) = 'active'
              AND b."buyerId" LIKE (
                'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0') || '-%'
              )
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS "laku_app_buyer_tenant" ON "Buyer";
CREATE POLICY "laku_app_buyer_tenant" ON "Buyer"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') = 'dashboard'
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "buyerId" LIKE (
            'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0') || '-%'
          )
        )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') = 'dashboard'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

DROP POLICY IF EXISTS "laku_app_offer_tenant" ON "Offer";
CREATE POLICY "laku_app_offer_tenant" ON "Offer"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') = 'dashboard'
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "status" = 'active'
          AND EXISTS (
            SELECT 1
            FROM "Buyer" b
            WHERE b."userId" = "Offer"."userId"
              AND lower(b.status) = 'active'
              AND b."buyerId" LIKE (
                'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0') || '-%'
              )
              AND (
                "Offer"."buyerId" IS NULL
                OR "Offer"."buyerId" = b."buyerId"
              )
          )
        )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') = 'dashboard'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );
