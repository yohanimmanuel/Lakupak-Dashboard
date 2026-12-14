-- Fix infinite recursion in Buyer RLS (20261214190000 queried Buyer inside
-- Buyer WITH CHECK). Keep distributor full control of own Buyer rows.
-- Marketplace writes use a SECURITY DEFINER helper (bypasses RLS for the
-- old-status lookup only) so Prospect create and Active profile updates work
-- without self-approval to Active.

CREATE OR REPLACE FUNCTION laku_marketplace_buyer_write_ok(
  p_buyer_id text,
  p_user_id integer,
  p_status text
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  app_uid text := NULLIF(current_setting('app.user_id', true), '');
  expected_id text;
  existing_status text;
BEGIN
  IF app_uid IS NULL OR p_user_id IS NULL OR p_buyer_id IS NULL THEN
    RETURN false;
  END IF;

  expected_id := 'LKB-' || lpad(app_uid, 8, '0') || '-' || p_user_id::text;
  IF p_buyer_id IS DISTINCT FROM expected_id THEN
    RETURN false;
  END IF;

  SELECT lower(b.status) INTO existing_status
  FROM "Buyer" b
  WHERE b."buyerId" = p_buyer_id;

  IF existing_status IS NULL THEN
    -- INSERT: access request only
    RETURN lower(coalesce(p_status, '')) = 'prospect';
  END IF;

  IF existing_status = 'active' THEN
    -- Profile/CRM field updates on an already-approved membership; status must stay Active
    RETURN lower(coalesce(p_status, '')) = 'active';
  END IF;

  IF existing_status = 'prospect' THEN
    -- May update Prospect fields; cannot self-approve to Active
    RETURN lower(coalesce(p_status, '')) = 'prospect';
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION laku_marketplace_buyer_write_ok(text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION laku_marketplace_buyer_write_ok(text, integer, text) TO laku_app;

DROP POLICY IF EXISTS "laku_app_buyer_tenant" ON "Buyer";
CREATE POLICY "laku_app_buyer_tenant" ON "Buyer"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "userId" IS NOT NULL
          AND "buyerId" = (
            'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0')
            || '-' || "userId"::text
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
          -- Distributor / sales: full control of own tenant Buyer rows
          -- (manual CRM buyers and Marketplace-linked LKB rows alike).
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND laku_marketplace_buyer_write_ok("buyerId", "userId", status)
        )
      )
    )
  );
