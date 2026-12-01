-- Assigned clients live on Buyer.salesAgentId. Drop the join table; selections are saved again from the agent form.
DROP TABLE IF EXISTS "SalesAgentClient";

ALTER TABLE "Buyer" ADD COLUMN IF NOT EXISTS "salesAgentId" TEXT;

CREATE INDEX IF NOT EXISTS "Buyer_salesAgentId_idx" ON "Buyer"("salesAgentId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Buyer_salesAgentId_fkey'
  ) THEN
    ALTER TABLE "Buyer"
      ADD CONSTRAINT "Buyer_salesAgentId_fkey"
      FOREIGN KEY ("salesAgentId") REFERENCES "SalesAgent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
