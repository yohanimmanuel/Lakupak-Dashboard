# Database RLS boundary (SEC-05)

## Status (phased)

| Layer | State |
|-------|--------|
| App-layer tenancy (`requireDashboardUser`, marketplace membership checks) | **Primary boundary (always)** |
| Role `laku_app` + least-privilege `GRANT`s | Migration `20261206220000_app_role_force_rls` |
| `FORCE ROW LEVEL SECURITY` on Order, Product, Buyer, Offer, MarketplacePasswordResetToken, KycResubmitToken | Same migration |
| Policies using `current_setting('app.user_id')` / `app.principal_type` | Same migration (highest-risk tables) |
| Runtime `SET LOCAL` via Prisma query wrapper + `withDbRlsTransaction` | Wired in `src/lib/db.ts`; enabled with `DB_APPLY_RLS_GUC=true` (same transaction as each query — required for PgBouncer) |
| Automated proof (distributor + marketplace isolation under `laku_app`) | **Green** via `tests/integration/rls-app-role-isolation.test.ts` (`npm run test:rls`) |
| Drop open theater policies that OR’d with tenant policies | Migration `20261206230000_drop_theater_rls_policies` (+ LKB `lpad` fix `20261206240000`) |
| Production `DATABASE_URL` as `laku_app` | **Not flipped yet** — keep privileged URL until staging cutover below |

Until `DATABASE_URL` uses `laku_app` **and** GUC application is proven under your pooler mode, **do not claim RLS alone is the security boundary**. Superuser connections still bypass RLS.

## Current production model

- Tenancy and authorization are enforced in the **application layer**.
- Prisma typically connects with a privileged database role. Open `USING (true)` policies do **not** isolate tenants for that role.
- New policies on high-risk tables fail closed for `laku_app` unless `app.user_id` (and principal type) are set, or `app.bypass_rls=on` for trusted jobs.

## Staging verification (required before activating `laku_app`)

1. Ensure migrations are applied (creates `laku_app`, FORCE RLS, rewritten policies).
2. Run the isolation suite against a disposable DB (same as CI):

   ```bash
   npm run test:rls
   ```

   Proof covers: dashboard principal cannot read another distributor’s Product/Order; marketplace principal only sees Active-membership orders; empty `app.user_id` returns no tenant rows.

3. On staging Postgres (once): `ALTER ROLE laku_app LOGIN PASSWORD '…'` (never commit the password). Keep `DIRECT_URL` as owner for Prisma migrate.
4. Point **staging** `DATABASE_URL` at `laku_app`; set `DB_APPLY_RLS_GUC=true`. Prefer `withDbRlsTransaction` under PgBouncer transaction pooling.
5. Smoke login, place order, dashboard order list. Then switch production `DATABASE_URL` the same way.

## Recommended env split (dev vs prod)

| Env | `DATABASE_URL` | `DIRECT_URL` | `DB_APPLY_RLS_GUC` |
|-----|----------------|--------------|--------------------|
| **Local / day-to-day dev** | `postgres.…` | `postgres.…` | unset / false |
| **Vercel production** | `laku_app.…@aws-1-…:6543` | `postgres.…` | `true` |

Local stays on postgres so you always see data. Production uses `laku_app` once this build is deployed (Prisma binds `app.user_id` in the **same transaction** as each query).

## Cutover checklist (staging → prod)

1. `npm run test:rls` green on a migrated database.
2. `ALTER ROLE laku_app LOGIN PASSWORD '…'` (or Supabase dashboard).
3. Deploy the build that wraps queries with SET LOCAL (see `src/lib/db.ts`) **and** binds principals in:
   - GraphQL (`runWithDbSecurityContext`; marketplace/sales JWT → explicit scoped principal context (`bypassRls: false`); dashboard stays GUC-bound)
   - `getAuthenticatedUserId` / `getAuthenticatedMarketplaceUserId`
   - Marketplace login/register (authenticated tenant context for membership writes)
   - Sales session (dashboard principal = distributor `userId`)
   - Storefront scope from JWT `distributorId` + `storefrontDistributorId` ALS stash when Buyer lookup is empty
4. **Preview first**: Vercel Preview `DATABASE_URL` = `laku_app.…` (same **aws-1** pooler host as postgres), `DIRECT_URL` = owner, `DB_APPLY_RLS_GUC=true`. Smoke dashboard login + home metrics + marketplace web login.
5. Then Production with the same three vars. Keep local `.env` on `postgres.…`.
6. Instant rollback: Production `DATABASE_URL` → `postgres.…`, `DB_APPLY_RLS_GUC` → `false`, redeploy.

## Near-term until cutover completes

- Keep closing IDOR gaps in GraphQL/REST.
- Do not add more open `USING (true)` policies that imply false isolation.
- App-layer membership revoke (Active-only order detail) remains authoritative for storefront access.
