-- Public storefront URL path: shop.lakupak.com/{storefrontSlug}
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "storefrontSlug" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "User_storefrontSlug_key" ON "User"("storefrontSlug");
