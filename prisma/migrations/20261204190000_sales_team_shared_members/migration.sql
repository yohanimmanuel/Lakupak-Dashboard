-- A salesman can belong to more than one sales team.
CREATE TABLE IF NOT EXISTS "SalesTeamMember" (
    "id" TEXT NOT NULL,
    "salesTeamId" TEXT NOT NULL,
    "salesAgentId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SalesTeamMember_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SalesTeamMember_salesTeamId_salesAgentId_key"
  ON "SalesTeamMember"("salesTeamId", "salesAgentId");
CREATE INDEX IF NOT EXISTS "SalesTeamMember_salesTeamId_idx" ON "SalesTeamMember"("salesTeamId");
CREATE INDEX IF NOT EXISTS "SalesTeamMember_salesAgentId_idx" ON "SalesTeamMember"("salesAgentId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'SalesTeamMember_salesTeamId_fkey'
  ) THEN
    ALTER TABLE "SalesTeamMember"
      ADD CONSTRAINT "SalesTeamMember_salesTeamId_fkey"
      FOREIGN KEY ("salesTeamId") REFERENCES "SalesTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'SalesTeamMember_salesAgentId_fkey'
  ) THEN
    ALTER TABLE "SalesTeamMember"
      ADD CONSTRAINT "SalesTeamMember_salesAgentId_fkey"
      FOREIGN KEY ("salesAgentId") REFERENCES "SalesAgent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

INSERT INTO "SalesTeamMember" ("id", "salesTeamId", "salesAgentId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, a."teamId", a."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "SalesAgent" a
WHERE a."teamId" IS NOT NULL
ON CONFLICT ("salesTeamId", "salesAgentId") DO NOTHING;

ALTER TABLE "SalesTeamMember" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE policyname = 'Users can manage own sales team members'
  ) THEN
    CREATE POLICY "Users can manage own sales team members"
      ON "SalesTeamMember" FOR ALL
      USING (
        "salesTeamId" IN (SELECT id FROM "SalesTeam" WHERE "userId" IS NOT NULL)
      );
  END IF;
END $$;
