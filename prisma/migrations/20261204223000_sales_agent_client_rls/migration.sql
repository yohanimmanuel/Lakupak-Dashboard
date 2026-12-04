-- SalesAgentClient links buyers to sales agents (used for assignedClients).
-- Mirror SalesTarget / SalesTeamMember: access only through a SalesAgent row.
ALTER TABLE "SalesAgentClient" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE policyname = 'Users can manage own sales agent clients'
  ) THEN
    CREATE POLICY "Users can manage own sales agent clients"
      ON "SalesAgentClient" FOR ALL
      USING (
        "salesAgentId" IN (SELECT id FROM "SalesAgent" WHERE "userId" IS NOT NULL)
      )
      WITH CHECK (
        "salesAgentId" IN (SELECT id FROM "SalesAgent" WHERE "userId" IS NOT NULL)
      );
  END IF;
END $$;
