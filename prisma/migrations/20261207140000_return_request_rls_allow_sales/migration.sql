-- Sales returns leave marketplaceUserId NULL. The old policy blocked those rows
-- even when app.bypass_rls was set, so salesman return create failed under laku_app.
-- Align with other tenant tables: honor bypass, keep buyer-owned rows visible by id.

DROP POLICY IF EXISTS "Application can manage order return requests"
  ON "OrderReturnRequest";

CREATE POLICY "Application can manage order return requests"
  ON "OrderReturnRequest"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "marketplaceUserId" IS NOT NULL
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "marketplaceUserId" IS NOT NULL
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

-- Same pattern for cancellations (buyer-only today; keep bypass for authed app paths).
DROP POLICY IF EXISTS "Application can manage order cancellations"
  ON "OrderCancellation";

CREATE POLICY "Application can manage order cancellations"
  ON "OrderCancellation"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "marketplaceUserId" IS NOT NULL
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "marketplaceUserId" IS NOT NULL
  );
