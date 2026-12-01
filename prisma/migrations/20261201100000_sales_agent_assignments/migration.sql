-- Sales agent marketplace credentials (driver-style username + passwordHash)
ALTER TABLE "SalesAgent" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "SalesAgent" ALTER COLUMN "phone" DROP NOT NULL;
ALTER TABLE "SalesAgent" ALTER COLUMN "role" DROP NOT NULL;
ALTER TABLE "SalesAgent" ALTER COLUMN "status" SET DEFAULT 'active';

ALTER TABLE "SalesAgent" ADD COLUMN IF NOT EXISTS "username" TEXT;
ALTER TABLE "SalesAgent" ADD COLUMN IF NOT EXISTS "passwordHash" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "SalesAgent_username_key" ON "SalesAgent"("username");

-- Assigned products: variant SKU scope (offer-style)
ALTER TABLE "FavoriteProduct" ADD COLUMN IF NOT EXISTS "variantScope" TEXT NOT NULL DEFAULT 'entire';
ALTER TABLE "FavoriteProduct" ADD COLUMN IF NOT EXISTS "variantOptionIds" JSONB;

-- Assigned clients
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
