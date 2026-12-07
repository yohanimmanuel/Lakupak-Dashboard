-- Registration under laku_app: Company had no INSERT policy, so distributor signup
-- always failed (bypass GUC alone does nothing unless a policy checks it).
-- Align Company / User / MarketplaceUser / Address with app.bypass_rls.

-- ---------------------------------------------------------------------------
-- Company
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can view own company" ON "Company";
DROP POLICY IF EXISTS "Users can update own company" ON "Company";
DROP POLICY IF EXISTS "laku_app_company_tenant" ON "Company";

CREATE POLICY "laku_app_company_tenant" ON "Company"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id IN (
        SELECT u."companyId"
        FROM "User" u
        WHERE u.id = NULLIF(current_setting('app.user_id', true), '')::int
          AND u."companyId" IS NOT NULL
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id IN (
        SELECT u."companyId"
        FROM "User" u
        WHERE u.id = NULLIF(current_setting('app.user_id', true), '')::int
          AND u."companyId" IS NOT NULL
      )
    )
  );

-- ---------------------------------------------------------------------------
-- User (dashboard)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can insert own profile" ON "User";
DROP POLICY IF EXISTS "Users can update own profile" ON "User";
DROP POLICY IF EXISTS "Users can view own profile" ON "User";
DROP POLICY IF EXISTS "laku_app_user_tenant" ON "User";

CREATE POLICY "laku_app_user_tenant" ON "User"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

-- ---------------------------------------------------------------------------
-- MarketplaceUser
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Marketplace users can manage own profile" ON "MarketplaceUser";
DROP POLICY IF EXISTS "laku_app_marketplace_user" ON "MarketplaceUser";

CREATE POLICY "laku_app_marketplace_user" ON "MarketplaceUser"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
    OR true
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR true
  );

-- ---------------------------------------------------------------------------
-- Address
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Marketplace users can manage own addresses" ON "Address";
DROP POLICY IF EXISTS "laku_app_address" ON "Address";

CREATE POLICY "laku_app_address" ON "Address"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "userId" IS NOT NULL
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "userId" IS NOT NULL
  );
