-- SEC-02 / SEC-05 / SEC-06: tenant-bound RLS under laku_app
-- - Fix MarketplaceUser OR true and Address userId IS NOT NULL
-- - Treat principal_type sales like dashboard for distributor-owned rows
-- - Replace legacy permissive policies on Supplier / variants / OrderItem / Sales*

-- ---------------------------------------------------------------------------
-- MarketplaceUser (own row only; registration/recovery via app.bypass_rls)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Marketplace users can manage own profile" ON "MarketplaceUser";
DROP POLICY IF EXISTS "laku_app_marketplace_user" ON "MarketplaceUser";

ALTER TABLE "MarketplaceUser" FORCE ROW LEVEL SECURITY;

CREATE POLICY "laku_app_marketplace_user" ON "MarketplaceUser"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

-- ---------------------------------------------------------------------------
-- Address (marketplace owner only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Marketplace users can manage own addresses" ON "Address";
DROP POLICY IF EXISTS "laku_app_address" ON "Address";

ALTER TABLE "Address" FORCE ROW LEVEL SECURITY;

CREATE POLICY "laku_app_address" ON "Address"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

-- ---------------------------------------------------------------------------
-- Product / Order / Buyer / Offer: allow sales principal (distributor tenant)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "laku_app_product_tenant" ON "Product";
CREATE POLICY "laku_app_product_tenant" ON "Product"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "marketplaceStatus" = 'Published'
        )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

DROP POLICY IF EXISTS "laku_app_order_tenant" ON "Order";
CREATE POLICY "laku_app_order_tenant" ON "Order"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "buyerId" IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM "Buyer" b
            WHERE b."buyerId" = "Order"."buyerId"
              AND b."userId" = "Order"."userId"
              AND lower(b.status) = 'active'
              AND b."buyerId" LIKE (
                'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0') || '-%'
              )
          )
        )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "buyerId" IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM "Buyer" b
            WHERE b."buyerId" = "Order"."buyerId"
              AND b."userId" = "Order"."userId"
              AND lower(b.status) = 'active'
              AND b."buyerId" LIKE (
                'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0') || '-%'
              )
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS "laku_app_buyer_tenant" ON "Buyer";
CREATE POLICY "laku_app_buyer_tenant" ON "Buyer"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "buyerId" LIKE (
            'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0') || '-%'
          )
        )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

DROP POLICY IF EXISTS "laku_app_offer_tenant" ON "Offer";
CREATE POLICY "laku_app_offer_tenant" ON "Offer"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
          AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "status" = 'active'
          AND EXISTS (
            SELECT 1
            FROM "Buyer" b
            WHERE b."userId" = "Offer"."userId"
              AND lower(b.status) = 'active'
              AND b."buyerId" LIKE (
                'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0') || '-%'
              )
              AND (
                "Offer"."buyerId" IS NULL
                OR "Offer"."buyerId" = b."buyerId"
              )
          )
        )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

-- ---------------------------------------------------------------------------
-- Supplier
-- ---------------------------------------------------------------------------
ALTER TABLE "Supplier" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Supplier" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own suppliers" ON "Supplier";
DROP POLICY IF EXISTS "Allow supplier operations" ON "Supplier";
DROP POLICY IF EXISTS "laku_app_supplier_tenant" ON "Supplier";

CREATE POLICY "laku_app_supplier_tenant" ON "Supplier"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

-- ---------------------------------------------------------------------------
-- ProductVariant / VariantOption (via Product ownership / published catalog)
-- ---------------------------------------------------------------------------
ALTER TABLE "ProductVariant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductVariant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage variants of own products" ON "ProductVariant";
DROP POLICY IF EXISTS "Public can view variants of published products" ON "ProductVariant";
DROP POLICY IF EXISTS "Allow product variant operations" ON "ProductVariant";
DROP POLICY IF EXISTS "laku_app_product_variant_tenant" ON "ProductVariant";

CREATE POLICY "laku_app_product_variant_tenant" ON "ProductVariant"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Product" p
        WHERE p.id = "ProductVariant"."productId"
          AND (
            (
              COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
              AND p."userId" = NULLIF(current_setting('app.user_id', true), '')::int
            )
            OR (
              current_setting('app.principal_type', true) = 'marketplace'
              AND p."marketplaceStatus" = 'Published'
            )
          )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Product" p
        WHERE p.id = "ProductVariant"."productId"
          AND p."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );

ALTER TABLE "VariantOption" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VariantOption" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage variant options of own products" ON "VariantOption";
DROP POLICY IF EXISTS "Public can view variant options of published products" ON "VariantOption";
DROP POLICY IF EXISTS "Allow variant option operations" ON "VariantOption";
DROP POLICY IF EXISTS "laku_app_variant_option_tenant" ON "VariantOption";

CREATE POLICY "laku_app_variant_option_tenant" ON "VariantOption"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Product" p
        WHERE p.id = "VariantOption"."productId"
          AND (
            (
              COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
              AND p."userId" = NULLIF(current_setting('app.user_id', true), '')::int
            )
            OR (
              current_setting('app.principal_type', true) = 'marketplace'
              AND p."marketplaceStatus" = 'Published'
            )
          )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Product" p
        WHERE p.id = "VariantOption"."productId"
          AND p."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );

-- ---------------------------------------------------------------------------
-- OrderItem (via Order tenancy)
-- ---------------------------------------------------------------------------
ALTER TABLE "OrderItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderItem" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view order items of own orders" ON "OrderItem";
DROP POLICY IF EXISTS "Users can insert order items to own orders" ON "OrderItem";
DROP POLICY IF EXISTS "Users can update order items of own orders" ON "OrderItem";
DROP POLICY IF EXISTS "Allow order item operations" ON "OrderItem";
DROP POLICY IF EXISTS "laku_app_order_item_tenant" ON "OrderItem";

CREATE POLICY "laku_app_order_item_tenant" ON "OrderItem"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o."orderId" = "OrderItem"."orderId"
          AND (
            (
              COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
              AND o."userId" = NULLIF(current_setting('app.user_id', true), '')::int
            )
            OR (
              current_setting('app.principal_type', true) = 'marketplace'
              AND o."buyerId" IS NOT NULL
              AND EXISTS (
                SELECT 1
                FROM "Buyer" b
                WHERE b."buyerId" = o."buyerId"
                  AND b."userId" = o."userId"
                  AND lower(b.status) = 'active'
                  AND b."buyerId" LIKE (
                    'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0') || '-%'
                  )
              )
            )
          )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Order" o
        WHERE o."orderId" = "OrderItem"."orderId"
          AND (
            (
              COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
              AND o."userId" = NULLIF(current_setting('app.user_id', true), '')::int
            )
            OR (
              current_setting('app.principal_type', true) = 'marketplace'
              AND o."buyerId" IS NOT NULL
              AND EXISTS (
                SELECT 1
                FROM "Buyer" b
                WHERE b."buyerId" = o."buyerId"
                  AND b."userId" = o."userId"
                  AND lower(b.status) = 'active'
                  AND b."buyerId" LIKE (
                    'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0') || '-%'
                  )
              )
            )
          )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- SalesJob / SalesJobSettings / ClientMatchCandidate / SalesJobSchedule
-- ---------------------------------------------------------------------------
ALTER TABLE "SalesJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesJob" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow sales job operations" ON "SalesJob";
DROP POLICY IF EXISTS "laku_app_sales_job_tenant" ON "SalesJob";

CREATE POLICY "laku_app_sales_job_tenant" ON "SalesJob"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "distributorId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "distributorId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

ALTER TABLE "SalesJobSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesJobSettings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow sales job settings operations" ON "SalesJobSettings";
DROP POLICY IF EXISTS "laku_app_sales_job_settings_tenant" ON "SalesJobSettings";

CREATE POLICY "laku_app_sales_job_settings_tenant" ON "SalesJobSettings"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "distributorId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "distributorId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

ALTER TABLE "ClientMatchCandidate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ClientMatchCandidate" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow client match candidate operations" ON "ClientMatchCandidate";
DROP POLICY IF EXISTS "laku_app_client_match_candidate_tenant" ON "ClientMatchCandidate";

CREATE POLICY "laku_app_client_match_candidate_tenant" ON "ClientMatchCandidate"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "distributorId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "distributorId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

ALTER TABLE "SalesJobSchedule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesJobSchedule" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow sales job schedule operations" ON "SalesJobSchedule";
DROP POLICY IF EXISTS "laku_app_sales_job_schedule_tenant" ON "SalesJobSchedule";

CREATE POLICY "laku_app_sales_job_schedule_tenant" ON "SalesJobSchedule"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "SalesJob" j
        WHERE j.id = "SalesJobSchedule"."jobId"
          AND j."distributorId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "SalesJob" j
        WHERE j.id = "SalesJobSchedule"."jobId"
          AND j."distributorId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );

-- ---------------------------------------------------------------------------
-- SalesAgent / SalesTeam / SalesAgentClient
-- ---------------------------------------------------------------------------
ALTER TABLE "SalesAgent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesAgent" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own sales agents" ON "SalesAgent";
DROP POLICY IF EXISTS "laku_app_sales_agent_tenant" ON "SalesAgent";

CREATE POLICY "laku_app_sales_agent_tenant" ON "SalesAgent"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

ALTER TABLE "SalesTeam" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesTeam" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own sales teams" ON "SalesTeam";
DROP POLICY IF EXISTS "laku_app_sales_team_tenant" ON "SalesTeam";

CREATE POLICY "laku_app_sales_team_tenant" ON "SalesTeam"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

ALTER TABLE "SalesAgentClient" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesAgentClient" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage own sales agent clients" ON "SalesAgentClient";
DROP POLICY IF EXISTS "Sales agent clients must reference an agent" ON "SalesAgentClient";
DROP POLICY IF EXISTS "laku_app_sales_agent_client_tenant" ON "SalesAgentClient";

CREATE POLICY "laku_app_sales_agent_client_tenant" ON "SalesAgentClient"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "SalesAgent" sa
        WHERE sa.id = "SalesAgentClient"."salesAgentId"
          AND sa."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "SalesAgent" sa
        WHERE sa.id = "SalesAgentClient"."salesAgentId"
          AND sa."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );
