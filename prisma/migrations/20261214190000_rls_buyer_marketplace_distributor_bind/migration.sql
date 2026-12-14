-- Tighten marketplace Buyer writes: buyerId prefix alone was not enough.
-- Require buyerId = LKB-<self>-<userId> so the distributor column cannot
-- be detached from the membership id. Also block forging Active membership
-- (insert/promote to Active) unless an Active row already exists; Prospect
-- access-request creates remain allowed with the bound ids.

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
          AND (
            -- Access-request path: create/update Prospect only.
            lower(status) = 'prospect'
            OR (
              -- Profile updates on an already-approved membership.
              lower(status) = 'active'
              AND EXISTS (
                SELECT 1
                FROM "Buyer" existing
                WHERE existing."buyerId" = "Buyer"."buyerId"
                  AND existing."userId" = "Buyer"."userId"
                  AND lower(existing.status) = 'active'
              )
            )
          )
        )
      )
    )
  );
