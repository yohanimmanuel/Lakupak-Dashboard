# Database RLS boundary (SEC-05)

## Status (phased)

| Layer | State |
|-------|--------|
| App-layer tenancy (`requireDashboardUser`, marketplace membership checks) | **Primary boundary (always)** |
| Role `laku_app` + least-privilege `GRANT`s | Migration `20261206220000_app_role_force_rls` |
| `FORCE ROW LEVEL SECURITY` on Order, Product, Buyer, Offer, MarketplacePasswordResetToken, KycResubmitToken | Same migration |
| Policies using `current_setting('app.user_id')` / `app.principal_type` | Same migration (highest-risk tables) |
| Runtime `SET LOCAL` / `set_config` via `applyDbRlsGuc` / `withDbRlsTransaction` | Wired in `src/lib/db.ts`; **opt-in** with `DB_APPLY_RLS_GUC=true` |
| Production `DATABASE_URL` as `laku_app` | **Not flipped yet** — keep privileged URL until staging proof |

Until `DATABASE_URL` uses `laku_app` **and** GUC application is proven under your pooler mode, **do not claim RLS alone is the security boundary**. Superuser connections still bypass RLS.

## Current production model

- Tenancy and authorization are enforced in the **application layer**.
- Prisma typically connects with a privileged database role. Open `USING (true)` policies do **not** isolate tenants for that role.
- New policies on high-risk tables fail closed for `laku_app` unless `app.user_id` (and principal type) are set, or `app.bypass_rls=on` for trusted jobs.

## Cutover checklist (staging → prod)

1. Run migrations (creates `laku_app`, FORCE RLS, rewritten policies).
2. `ALTER ROLE laku_app LOGIN PASSWORD '…'` (or Supabase dashboard) — never commit the password.
3. Point a **staging** `DATABASE_URL` at `laku_app`; keep `DIRECT_URL` as owner for Prisma migrate.
4. Set `DB_APPLY_RLS_GUC=true`. Prefer `withDbRlsTransaction` for request work under PgBouncer transaction pooling (SET LOCAL must share the transaction with queries).
5. Proof: as `laku_app`, `SET LOCAL app.user_id = '<A>'` then `SELECT` another tenant’s `"Order"` / `"Product"` → zero rows; with matching id → own rows only.
6. Only then switch production `DATABASE_URL` to `laku_app`.

## Near-term until cutover completes

- Keep closing IDOR gaps in GraphQL/REST.
- Do not add more open `USING (true)` policies that imply false isolation.
- App-layer membership revoke (Active-only order detail) remains authoritative for storefront access.
