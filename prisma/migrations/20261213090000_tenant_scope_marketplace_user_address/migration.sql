-- SEC-01/03: Replace permissive MarketplaceUser / Address policies with owner-scoped rules.
-- Apply only after the app changes use principal_type=marketplace and app.user_id for
-- authenticated marketplace requests. Registration/reset bootstrap uses system principal
-- plus app.bypass_rls from the server-only runWithSystemBypassDb wrapper.

ALTER TABLE "MarketplaceUser" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MarketplaceUser" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "laku_app_marketplace_user" ON "MarketplaceUser";
DROP POLICY IF EXISTS "Marketplace users can manage own profile" ON "MarketplaceUser";
CREATE POLICY "laku_app_marketplace_user" ON "MarketplaceUser"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

ALTER TABLE "Address" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Address" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "laku_app_address" ON "Address";
DROP POLICY IF EXISTS "Marketplace users can manage own addresses" ON "Address";
CREATE POLICY "laku_app_address" ON "Address"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );
