-- Numeric JWT subject for salesman marketplace sessions. Existing rows are numbered in creation order.
ALTER TABLE "SalesAgent" ADD COLUMN "loginId" INTEGER;

CREATE SEQUENCE "SalesAgent_loginId_seq";

UPDATE "SalesAgent"
SET "loginId" = nextval('"SalesAgent_loginId_seq"')
WHERE "loginId" IS NULL;

SELECT setval(
  '"SalesAgent_loginId_seq"',
  GREATEST((SELECT COALESCE(MAX("loginId"), 1) FROM "SalesAgent"), 1)
);

ALTER TABLE "SalesAgent" ALTER COLUMN "loginId" SET NOT NULL;
ALTER TABLE "SalesAgent" ALTER COLUMN "loginId" SET DEFAULT nextval('"SalesAgent_loginId_seq"');
ALTER SEQUENCE "SalesAgent_loginId_seq" OWNED BY "SalesAgent"."loginId";

CREATE UNIQUE INDEX "SalesAgent_loginId_key" ON "SalesAgent"("loginId");
