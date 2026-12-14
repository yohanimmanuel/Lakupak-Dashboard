# RLS bypass classification (SEC-03)

Ordinary authenticated traffic must use `runAsAuthedDb` / `runWithDbSecurityContext` with `bypassRls: false` so `app.user_id` + `app.principal_type` drive policies.

`runWithSystemBypassDb` sets `app.bypass_rls=on`. Keep it only for:

| Class | Examples |
|-------|----------|
| **Pre-auth bootstrap** | Login, register, password reset, OTP, Google register proof, JWT user lookup before tenant GUC (`resolveDashboardUserId`, `getAuthenticatedMarketplaceUserId` account/membership resolve after crypto verify) |
| **Platform administration** | `/api/platform-admin/**` (cross-tenant) |
| **Trusted system / ops** | `/api/health`, telemetry ingest when no tenant principal, cron-style jobs, `/api/user-activity/metrics` (cross-tenant aggregates), marketplace post-order client-match finalize (`ClientMatchCandidate` / prospect merge), platform-admin branches of `/api/buyers/return-stock` and `return-records-sync` |
| **Driver JWT flows** | Driver routes (no `driver` principal in RLS yet — treat as system until a driver policy set exists) |
| **Public storefront reads** | Unauthenticated storefront slug / by-distributor / latest-updates / followers-count |

| Class | Must **not** use system bypass |
|-------|--------------------------------|
| **Authenticated tenant** | Dashboard settings (`/api/user/*`), company billing, navbar glance, GraphQL after auth, mobile marketplace/sales handlers, Laku AI chat/conversations, places prospecting, WhatsApp CS / automations copilot, `runAsAuthedDb` callers |

When adding a new `runWithSystemBypassDb` call, document which class it belongs to in a one-line comment above the call, then add the path to `ALLOWED` in `scripts/check-system-bypass-allowlist.mjs` (`npm run check:system-bypass` / CI).
