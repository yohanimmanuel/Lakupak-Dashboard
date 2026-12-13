-- SEC-01/03: Remove legacy permissive RLS policies that only checked non-null tenant IDs.
-- PostgreSQL combines permissive policies with OR, so these legacy policies defeated
-- the stricter laku_app tenant policies added later.
--
-- The app authorization layer remains required. These changes make laku_app's RLS
-- tenant checks an independent enforcement layer for the main business entities.

-- Policies replaced by laku_app tenant policies in 20261206220000_app_role_force_rls.
DROP POLICY IF EXISTS "Users can view own profile" ON "User";
DROP POLICY IF EXISTS "Users can update own profile" ON "User";
DROP POLICY IF EXISTS "Users can insert own profile" ON "User";
DROP POLICY IF EXISTS "Users can manage own buyers" ON "Buyer";
DROP POLICY IF EXISTS "Users can manage own products" ON "Product";
DROP POLICY IF EXISTS "Public can view published products" ON "Product";
DROP POLICY IF EXISTS "Users can manage own orders" ON "Order";
DROP POLICY IF EXISTS "Users can manage own offers" ON "Offer";

-- Legacy tenant predicates that accepted any non-null userId are not safe as a
-- database tenant boundary. Remove these permissive policies; app-level role checks
-- and scoped resolver queries remain in place, while laku_app policies enforce the
-- high-risk tenant roots.
DROP POLICY IF EXISTS "Users can manage own suppliers" ON "Supplier";
DROP POLICY IF EXISTS "Users can manage variants of own products" ON "ProductVariant";
DROP POLICY IF EXISTS "Public can view variants of published products" ON "ProductVariant";
DROP POLICY IF EXISTS "Users can manage variant options of own products" ON "VariantOption";
DROP POLICY IF EXISTS "Public can view variant options of published products" ON "VariantOption";
DROP POLICY IF EXISTS "Users can view order items of own orders" ON "OrderItem";
DROP POLICY IF EXISTS "Users can insert order items to own orders" ON "OrderItem";
DROP POLICY IF EXISTS "Users can update order items of own orders" ON "OrderItem";
DROP POLICY IF EXISTS "Users can manage discount types of own offers" ON "OfferDiscountType";
DROP POLICY IF EXISTS "Users can manage offer products of own offers" ON "OfferProduct";
DROP POLICY IF EXISTS "Users can manage date ranges of own offers" ON "DateRange";
DROP POLICY IF EXISTS "Users can view usage of own offers" ON "OfferUsageTracking";

-- These policies also used only a non-null userId as proof of ownership.
DROP POLICY IF EXISTS "Marketplace users can manage own activities" ON "UserActivity";
DROP POLICY IF EXISTS "Users can manage own sales agents" ON "SalesAgent";
DROP POLICY IF EXISTS "Users can manage own sales teams" ON "SalesTeam";
DROP POLICY IF EXISTS "Users can view sales targets of own agents" ON "SalesTarget";
DROP POLICY IF EXISTS "Users can manage sales targets of own agents" ON "SalesTarget";
