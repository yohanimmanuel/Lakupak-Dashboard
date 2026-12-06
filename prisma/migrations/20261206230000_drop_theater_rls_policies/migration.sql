-- SEC-05 follow-up: remove open/theater policies that OR with laku_app_* tenants.
-- Postgres RLS permits a row when ANY policy passes; "userId IS NOT NULL" and
-- "Published" public SELECT therefore defeated tenant isolation under laku_app.

-- Product
DROP POLICY IF EXISTS "Users can manage own products" ON "Product";
DROP POLICY IF EXISTS "Public can view published products" ON "Product";
DROP POLICY IF EXISTS "Allow product operations" ON "Product";

-- Order
DROP POLICY IF EXISTS "Users can manage own orders" ON "Order";
DROP POLICY IF EXISTS "Allow order operations" ON "Order";

-- Buyer
DROP POLICY IF EXISTS "Users can manage own buyers" ON "Buyer";
DROP POLICY IF EXISTS "Allow buyer operations" ON "Buyer";

-- Offer
DROP POLICY IF EXISTS "Users can manage own offers" ON "Offer";
DROP POLICY IF EXISTS "Allow offer operations" ON "Offer";
