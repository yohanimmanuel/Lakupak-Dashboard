-- SEC-06 follow-up: replace remaining theater policies under laku_app.
-- Also allow marketplace principals to SELECT distributor User/Company when
-- they have an Active LKB membership (storefront profile without system bypass).

-- ---------------------------------------------------------------------------
-- User: marketplace may read Active-membership distributors (SELECT via USING)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "laku_app_user_tenant" ON "User";
CREATE POLICY "laku_app_user_tenant" ON "User"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "Buyer" b
        WHERE b."userId" = "User".id
          AND lower(b.status) = 'active'
          AND b."buyerId" = (
            'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0')
            || '-' || "User".id::text
          )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id = NULLIF(current_setting('app.user_id', true), '')::int
    )
  );

-- ---------------------------------------------------------------------------
-- Company: marketplace may read company of Active-membership distributor
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "laku_app_company_tenant" ON "Company";
CREATE POLICY "laku_app_company_tenant" ON "Company"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id IN (
        SELECT u."companyId"
        FROM "User" u
        WHERE u.id = NULLIF(current_setting('app.user_id', true), '')::int
          AND u."companyId" IS NOT NULL
      )
    )
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM "User" u
        JOIN "Buyer" b ON b."userId" = u.id
        WHERE u."companyId" = "Company".id
          AND lower(b.status) = 'active'
          AND b."buyerId" = (
            'LKB-' || lpad(NULLIF(current_setting('app.user_id', true), ''), 8, '0')
            || '-' || u.id::text
          )
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND id IN (
        SELECT u."companyId"
        FROM "User" u
        WHERE u.id = NULLIF(current_setting('app.user_id', true), '')::int
          AND u."companyId" IS NOT NULL
      )
    )
  );

-- ---------------------------------------------------------------------------
-- OfferUsageTracking (remove USING/WITH CHECK true)
-- ---------------------------------------------------------------------------
ALTER TABLE "OfferUsageTracking" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OfferUsageTracking" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view usage of own offers" ON "OfferUsageTracking";
DROP POLICY IF EXISTS "System can track offer usage" ON "OfferUsageTracking";
DROP POLICY IF EXISTS "System can update offer usage" ON "OfferUsageTracking";
DROP POLICY IF EXISTS "laku_app_offer_usage_tenant" ON "OfferUsageTracking";

CREATE POLICY "laku_app_offer_usage_tenant" ON "OfferUsageTracking"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND (
        (
          COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
          AND EXISTS (
            SELECT 1 FROM "Offer" o
            WHERE o."offerId" = "OfferUsageTracking"."offerId"
              AND o."userId" = NULLIF(current_setting('app.user_id', true), '')::int
          )
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "marketplaceUserId" = NULLIF(current_setting('app.user_id', true), '')::int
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
          AND EXISTS (
            SELECT 1 FROM "Offer" o
            WHERE o."offerId" = "OfferUsageTracking"."offerId"
              AND o."userId" = NULLIF(current_setting('app.user_id', true), '')::int
          )
        )
        OR (
          current_setting('app.principal_type', true) = 'marketplace'
          AND "marketplaceUserId" = NULLIF(current_setting('app.user_id', true), '')::int
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- SalesTarget / FieldReport / FavoriteProduct via SalesAgent.userId
-- ---------------------------------------------------------------------------
ALTER TABLE "SalesTarget" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SalesTarget" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view sales targets of own agents" ON "SalesTarget";
DROP POLICY IF EXISTS "Users can manage sales targets of own agents" ON "SalesTarget";
DROP POLICY IF EXISTS "laku_app_sales_target_tenant" ON "SalesTarget";
CREATE POLICY "laku_app_sales_target_tenant" ON "SalesTarget"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "SalesAgent" sa
        WHERE sa.id = "SalesTarget"."salesAgentId"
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
        SELECT 1 FROM "SalesAgent" sa
        WHERE sa.id = "SalesTarget"."salesAgentId"
          AND sa."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );

ALTER TABLE "FieldReport" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FieldReport" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage field reports of own agents" ON "FieldReport";
DROP POLICY IF EXISTS "laku_app_field_report_tenant" ON "FieldReport";
CREATE POLICY "laku_app_field_report_tenant" ON "FieldReport"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "SalesAgent" sa
        WHERE sa.id = "FieldReport"."salesAgentId"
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
        SELECT 1 FROM "SalesAgent" sa
        WHERE sa.id = "FieldReport"."salesAgentId"
          AND sa."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );

ALTER TABLE "FavoriteProduct" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FavoriteProduct" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can manage favorite products of own agents" ON "FavoriteProduct";
DROP POLICY IF EXISTS "laku_app_favorite_product_tenant" ON "FavoriteProduct";
CREATE POLICY "laku_app_favorite_product_tenant" ON "FavoriteProduct"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "SalesAgent" sa
        WHERE sa.id = "FavoriteProduct"."salesAgentId"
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
        SELECT 1 FROM "SalesAgent" sa
        WHERE sa.id = "FavoriteProduct"."salesAgentId"
          AND sa."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );

-- ---------------------------------------------------------------------------
-- UserActivity / SearchHistory
-- ---------------------------------------------------------------------------
ALTER TABLE "UserActivity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UserActivity" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Marketplace users can manage own activities" ON "UserActivity";
DROP POLICY IF EXISTS "laku_app_user_activity_tenant" ON "UserActivity";
CREATE POLICY "laku_app_user_activity_tenant" ON "UserActivity"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "salesLoginId" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "SalesAgent" sa
        WHERE sa."loginId" = "UserActivity"."salesLoginId"
          AND sa."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "salesLoginId" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "SalesAgent" sa
        WHERE sa."loginId" = "UserActivity"."salesLoginId"
          AND sa."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );

ALTER TABLE "SearchHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SearchHistory" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "laku_app_search_history_tenant" ON "SearchHistory";
CREATE POLICY "laku_app_search_history_tenant" ON "SearchHistory"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "salesLoginId" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "SalesAgent" sa
        WHERE sa."loginId" = "SearchHistory"."salesLoginId"
          AND sa."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      current_setting('app.principal_type', true) = 'marketplace'
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::int
    )
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND "salesLoginId" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "SalesAgent" sa
        WHERE sa."loginId" = "SearchHistory"."salesLoginId"
          AND sa."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );

-- ---------------------------------------------------------------------------
-- AiConversation / AiMessage: owner-scoped (replace USING true theater)
-- ---------------------------------------------------------------------------
ALTER TABLE "AiConversation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiConversation" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow AI conversation operations" ON "AiConversation";
DROP POLICY IF EXISTS "laku_app_ai_conversation_own" ON "AiConversation";
CREATE POLICY "laku_app_ai_conversation_own" ON "AiConversation"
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

ALTER TABLE "AiMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiMessage" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow AI message operations" ON "AiMessage";
DROP POLICY IF EXISTS "laku_app_ai_message_own" ON "AiMessage";
CREATE POLICY "laku_app_ai_message_own" ON "AiMessage"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "AiConversation" c
        WHERE c.id = "AiMessage"."conversationId"
          AND c."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR (
      COALESCE(current_setting('app.principal_type', true), 'dashboard') IN ('dashboard', 'sales')
      AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "AiConversation" c
        WHERE c.id = "AiMessage"."conversationId"
          AND c."userId" = NULLIF(current_setting('app.user_id', true), '')::int
      )
    )
  );
