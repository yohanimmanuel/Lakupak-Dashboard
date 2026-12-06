-- SEC-05: Phased real RLS boundary
-- 1) Restricted app role (password set out-of-band; DIRECT_URL stays owner for migrations)
-- 2) FORCE ROW LEVEL SECURITY on high-risk tenant tables
-- 3) Policies bound to current_setting('app.user_id') / app.principal_type
--
-- Superuser DATABASE_URL (typical today) still bypasses RLS. Switch runtime DATABASE_URL
-- to laku_app only after SET LOCAL / set_config GUC is enabled (see docs/security/rls-boundary.md).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'laku_app') THEN
    CREATE ROLE laku_app NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO laku_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO laku_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO laku_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO laku_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO laku_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO laku_app;

-- Helper: bypass for batch jobs when GUC app.bypass_rls = 'on' (never set from untrusted clients).
-- Tenant match: dashboard distributor userId OR marketplace principal via related rows.

-- ---------------------------------------------------------------------------
-- Order (distributor-owned; marketplace buyers via active membership + buyerId)
-- ---------------------------------------------------------------------------
ALTER TABLE "Order" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Order" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow order operations" ON "Order";
DROP POLICY IF EXISTS "Users can manage own orders" ON "Order";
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

-- ---------------------------------------------------------------------------
-- Product / Buyer / Offer (distributor userId tenancy)
-- ---------------------------------------------------------------------------
ALTER TABLE "Product" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Product" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow product operations" ON "Product";
DROP POLICY IF EXISTS "Users can manage own products" ON "Product";
DROP POLICY IF EXISTS "laku_app_product_tenant" ON "Product";
CREATE POLICY "laku_app_product_tenant" ON "Product"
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
          -- Storefront catalog: published products visible to marketplace principals
          current_setting('app.principal_type', true) = 'marketplace'
          AND "marketplaceStatus" = 'Published'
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

ALTER TABLE "Buyer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Buyer" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow buyer operations" ON "Buyer";
DROP POLICY IF EXISTS "Users can manage own buyers" ON "Buyer";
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
          -- Retailer may see their own membership client rows (needed for Order/Offer policy EXISTS).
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

ALTER TABLE "Offer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Offer" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow offer operations" ON "Offer";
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

-- ---------------------------------------------------------------------------
-- Auth tokens (owner-bound; no open USING (true))
-- ---------------------------------------------------------------------------
ALTER TABLE "MarketplacePasswordResetToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MarketplacePasswordResetToken" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow password reset token operations" ON "MarketplacePasswordResetToken";
DROP POLICY IF EXISTS "Allow marketplace password reset token operations" ON "MarketplacePasswordResetToken";
DROP POLICY IF EXISTS "laku_app_mp_reset_token" ON "MarketplacePasswordResetToken";
CREATE POLICY "laku_app_mp_reset_token" ON "MarketplacePasswordResetToken"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND "marketplaceUserId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
    -- Unauthenticated reset flows set bypass or run before principal is known:
    OR NULLIF(current_setting('app.user_id', true), '') IS NULL
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR NULLIF(current_setting('app.user_id', true), '') IS NULL
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND "marketplaceUserId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

ALTER TABLE "KycResubmitToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "KycResubmitToken" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow kyc resubmit token operations" ON "KycResubmitToken";
DROP POLICY IF EXISTS "laku_app_kyc_resubmit_token" ON "KycResubmitToken";
CREATE POLICY "laku_app_kyc_resubmit_token" ON "KycResubmitToken"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR NULLIF(current_setting('app.user_id', true), '') IS NULL
    OR "userId" = NULLIF(current_setting('app.user_id', true), '')::int
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR NULLIF(current_setting('app.user_id', true), '') IS NULL
    OR "userId" = NULLIF(current_setting('app.user_id', true), '')::int
  );
