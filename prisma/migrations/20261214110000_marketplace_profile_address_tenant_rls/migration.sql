-- Tighten MarketplaceUser and Address policies without changing registration bootstrap flows.
-- Trusted bootstrap/system tasks must explicitly set app.bypass_rls=on.
-- Ordinary marketplace principals are restricted to their own rows.

DROP POLICY IF EXISTS "laku_app_marketplace_user" ON "MarketplaceUser";
CREATE POLICY "laku_app_marketplace_user" ON "MarketplaceUser"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

DROP POLICY IF EXISTS "laku_app_address" ON "Address";
CREATE POLICY "laku_app_address" ON "Address"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );
