-- A salesman can file a return for their client. Those orders are not tied to a MarketplaceUser.
ALTER TABLE "OrderReturnRequest" ALTER COLUMN "marketplaceUserId" DROP NOT NULL;

-- Child rows were blocked unless the parent had a marketplace user.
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
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM "OrderReturnRequest" rr
      WHERE rr.id = "OrderReturnRequestItem"."returnRequestId"
    )
  );
