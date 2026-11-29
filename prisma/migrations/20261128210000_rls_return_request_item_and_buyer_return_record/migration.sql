-- Defense-in-depth RLS for return line items + buyer CRM return history.
-- API still enforces auth; service role bypasses RLS.

-- ============================================================================
-- ORDER RETURN REQUEST ITEM (child of OrderReturnRequest)
-- ============================================================================
ALTER TABLE "OrderReturnRequestItem" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Application can manage order return request items"
  ON "OrderReturnRequestItem";

CREATE POLICY "Application can manage order return request items"
  ON "OrderReturnRequestItem"
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM "OrderReturnRequest" rr
      WHERE rr.id = "OrderReturnRequestItem"."returnRequestId"
        AND rr."marketplaceUserId" IS NOT NULL
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM "OrderReturnRequest" rr
      WHERE rr.id = "OrderReturnRequestItem"."returnRequestId"
        AND rr."marketplaceUserId" IS NOT NULL
    )
  );

-- ============================================================================
-- BUYER RETURN RECORD (CRM history; mirrors BuyerRecord)
-- ============================================================================
ALTER TABLE "BuyerReturnRecord" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow buyer return record operations"
  ON "BuyerReturnRecord";

CREATE POLICY "Allow buyer return record operations"
  ON "BuyerReturnRecord"
  FOR ALL
  USING (true)
  WITH CHECK (true);
