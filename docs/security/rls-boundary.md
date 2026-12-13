# Database RLS boundary (SEC-01 to SEC-05)

## Scope and status

This document describes the hardening branch. It is not a substitute for staging validation against the production-equivalent `laku_app` role and current Supabase schema.

| Requirement | Changes in this branch | Remaining verification |
|---|---|---|
| SEC-01 — Restrict RLS bypass | Authenticated GraphQL, Dashboard/Marketplace authentication contexts, Sales contexts, order reads and mobile order workflows now bind a tenant principal with `bypassRls: false`. A system-only bootstrap wrapper remains for unauthenticated registration/reset and controlled maintenance. | Audit all REST route-specific context overrides and exercise module CRUD in staging. |
| SEC-02 — Restricted DB role | Existing `laku_app` role migration retained. Added `getDbRoleSecurityStatus()` to report current role, superuser and BYPASSRLS attributes without exposing connection credentials. | Call only from a protected ops surface or staging console using the actual production-equivalent connection. Verify role attributes. |
| SEC-03 — Authorization | Existing GraphQL auth wrappers retained; tenant-scoped RLS now forms an additional layer for main tenant entities. Added owner-scoped MarketplaceUser and Address policies. | Full resolver/REST object-level authorization audit remains necessary for every nested ID and admin operation. |
| SEC-04 — TLS | Production validation now fails if strict TLS verification is requested for Supabase without a trusted CA. Without strict mode, missing CA remains a warning for compatibility. | Confirm `getDbTlsStatus().peerVerify === true` in deployed production. |
| SEC-05 — Injection/security tests | Converted the static Address sequence raw query from `$executeRawUnsafe` to tagged `$executeRaw`; added unit regression checks for authenticated RLS context and MarketplaceUser/Address policies. Existing RLS integration suite remains. | Run full unit, lint, typecheck, GraphQL auth guard, and database integration suites. Extend object-level tests across all modules. |

## Important security rules

- Do not set `bypassRls: true` for ordinary authenticated Dashboard, Marketplace, or Sales requests.
- `runAsAuthedDb` is tenant-scoped and must not set the bypass flag.
- `runWithSystemBypassDb` is server-only. Use it only for narrow unauthenticated bootstrap, password-reset, or controlled maintenance work. Never invoke it with client-controlled callbacks or data access without validating the operation.
- Never expose database connection strings, passwords, role secrets, or raw SQL errors through API responses.
- Prisma tagged `$queryRaw` and `$executeRaw` must be preferred. Never interpolate untrusted values into dynamic SQL or `Prisma.raw`.

## Migrations added

1. `20261213090000_tenant_scope_marketplace_user_address`: replaces the permissive MarketplaceUser/Address policies with owner-scoped policies. Authenticated Marketplace requests must bind `app.principal_type='marketplace'` and the authenticated `app.user_id`. Registration/bootstrap uses the narrow server-side system context.
2. `20261213100000_remove_legacy_permissive_rls_policies`: removes legacy policies that only required a non-null `userId` from the primary tenant entities and dependent tables. PostgreSQL permissive policies are OR-combined; leaving such policies in place would defeat the newer tenant policies.

**Apply these migrations to a disposable staging database first.** They may reveal additional missing owner policies in secondary tables; do not apply to production until all business flows pass.

## Staging rollout

1. Take a database backup or use a disposable staging database with schema/data representative of production.
2. Apply migrations through the privileged `DIRECT_URL` connection. Do not use `DATABASE_URL` for migrations.
3. Connect the app to staging using the restricted `laku_app` role and set `DB_APPLY_RLS_GUC=true`.
4. Verify role attributes with:

   ```sql
   SELECT rolname, rolsuper, rolbypassrls, rolcanlogin
   FROM pg_roles
   WHERE rolname = current_user;
   ```

   Expected: current role is `laku_app`, `rolsuper=false`, `rolbypassrls=false`, `rolcanlogin=true`.

5. Use `getDbRoleSecurityStatus()` in a protected staging diagnostic to independently confirm the runtime session role. Do not add this detail to a public health endpoint.
6. Run `npm run test:rls`, `npm run test:unit`, `npm run lint`, `npm run typecheck`, `npm run check:graphql-auth`, and `npm test`.
7. Smoke all critical workflows: Dashboard login/home; create/edit/delete buyers, suppliers, products, variants, offers; Marketplace login/profile/address/cart/checkout/orders/returns; Sales login/assigned buyers/orders/returns; registration and password reset; uploads and company settings.
8. Verify cross-tenant negative cases: a distributor cannot read/update another distributor's Buyer, Supplier, Product, Variant, Offer, Order, or child records; Marketplace accounts can access only their own profile and addresses; Sales agents can access only assigned buyers and orders within their distributor.
9. Only after all tests pass should the same migrations and release be considered for production. Keep a rollback plan and backup ready.

## Rollback

For an application-only rollback, restore the prior application release while retaining additive policy migrations only if they remain compatible. If a migration must be rolled back, prepare and review explicit reverse SQL against the exact production schema; do not drop policies ad hoc. Keep the restricted role and trusted TLS settings in place.
