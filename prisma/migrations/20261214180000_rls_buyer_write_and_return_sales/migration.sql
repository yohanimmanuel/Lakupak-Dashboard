-- Fix marketplace order create: Buyer WITH CHECK previously allowed only
-- dashboard/sales writes, so buyer upserts under marketplace GUC failed.
-- Fix sales return/cancel side tables: null marketplaceUserId rows need
-- distributor (dashboard/sales) ownership via the parent Order.

-- ---------------------------------------------------------------------------
-- Buyer: marketplace may INSERT/UPDATE own LKB-* rows
-- ---------------------------------------------------------------------------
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
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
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
  );

-- ---------------------------------------------------------------------------
-- OrderReturnRequest: buyer by marketplaceUserId; sales/dashboard by order tenant
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Application can manage order return requests"
  ON "OrderReturnRequest";

CREATE POLICY "Application can manage order return requests"
  ON "OrderReturnRequest"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "marketplaceUserId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o."orderId" = "OrderReturnRequest"."orderId"
          AND o."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "marketplaceUserId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o."orderId" = "OrderReturnRequest"."orderId"
          AND o."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );

DROP POLICY IF EXISTS "Application can manage order return request items"
  ON "OrderReturnRequestItem";

CREATE POLICY "Application can manage order return request items"
  ON "OrderReturnRequestItem"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR EXISTS (
      SELECT 1
      FROM "OrderReturnRequest" rr
      WHERE rr.id = "OrderReturnRequestItem"."returnRequestId"
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR EXISTS (
      SELECT 1
      FROM "OrderReturnRequest" rr
      WHERE rr.id = "OrderReturnRequestItem"."returnRequestId"
    )
  );

-- ---------------------------------------------------------------------------
-- OrderCancellation: same ownership model as return requests
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Application can manage order cancellations"
  ON "OrderCancellation";

CREATE POLICY "Application can manage order cancellations"
  ON "OrderCancellation"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "marketplaceUserId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o."orderId" = "OrderCancellation"."orderId"
          AND o."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "marketplaceUserId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o."orderId" = "OrderCancellation"."orderId"
          AND o."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );
