-- A buyer can be assigned to more than one sales agent.
CREATE TABLE IF NOT EXISTS "SalesAgentClient" (
    "id" TEXT NOT NULL,
    "salesAgentId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SalesAgentClient_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SalesAgentClient_salesAgentId_buyerId_key"
  ON "SalesAgentClient"("salesAgentId", "buyerId");
CREATE INDEX IF NOT EXISTS "SalesAgentClient_salesAgentId_idx" ON "SalesAgentClient"("salesAgentId");
CREATE INDEX IF NOT EXISTS "SalesAgentClient_buyerId_idx" ON "SalesAgentClient"("buyerId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'SalesAgentClient_salesAgentId_fkey'
  ) THEN
    ALTER TABLE "SalesAgentClient"
      ADD CONSTRAINT "SalesAgentClient_salesAgentId_fkey"
      FOREIGN KEY ("salesAgentId") REFERENCES "SalesAgent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'SalesAgentClient_buyerId_fkey'
  ) THEN
    ALTER TABLE "SalesAgentClient"
      ADD CONSTRAINT "SalesAgentClient_buyerId_fkey"
      FOREIGN KEY ("buyerId") REFERENCES "Buyer"("buyerId") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

INSERT INTO "SalesAgentClient" ("id", "salesAgentId", "buyerId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, b."salesAgentId", b."buyerId", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Buyer" b
WHERE b."salesAgentId" IS NOT NULL
ON CONFLICT ("salesAgentId", "buyerId") DO NOTHING;

ALTER TABLE "Buyer" DROP CONSTRAINT IF EXISTS "Buyer_salesAgentId_fkey";
DROP INDEX IF EXISTS "Buyer_salesAgentId_idx";
ALTER TABLE "Buyer" DROP COLUMN IF EXISTS "salesAgentId";
