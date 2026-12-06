-- SEC-09: JWT revocation via monotonic tokenVersion
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MarketplaceUser" ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- SEC-05: Replace weak SalesAgentClient policy that treated any agent with a userId as "own".
-- App-layer auth remains the tenancy boundary while Prisma uses a privileged DB role.
-- This policy only enforces referential integrity (row must belong to an existing SalesAgent).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'SalesAgentClient'
      AND policyname = 'Users can manage own sales agent clients'
  ) THEN
    DROP POLICY "Users can manage own sales agent clients" ON "SalesAgentClient";
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'SalesAgentClient'
      AND policyname = 'Sales agent clients require valid agent'
  ) THEN
    CREATE POLICY "Sales agent clients require valid agent"
      ON "SalesAgentClient" FOR ALL
      USING (
        EXISTS (SELECT 1 FROM "SalesAgent" a WHERE a.id = "SalesAgentClient"."salesAgentId")
      )
      WITH CHECK (
        EXISTS (SELECT 1 FROM "SalesAgent" a WHERE a.id = "SalesAgentClient"."salesAgentId")
      );
  END IF;
END $$;