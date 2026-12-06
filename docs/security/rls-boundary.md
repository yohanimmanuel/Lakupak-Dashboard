# Database RLS boundary (SEC-05)

## Current production model

- Tenancy and authorization are enforced in the **application layer** (GraphQL `requireDashboardUser` / marketplace helpers, REST `getAuthenticatedUserId`, etc.).
- Prisma connects with a privileged database role. Row Level Security policies that use `USING (true)` therefore do **not** provide real cross-tenant isolation by themselves.
- Treat open RLS policies as a compliance baseline (RLS enabled) plus defense-in-depth only when the app role is later restricted.

## Near-term fixes

- Keep closing IDOR gaps in GraphQL/REST (client-supplied `userId` / `orderId` must bind to the authenticated principal).
- Avoid “own row” policy names that do not actually bind to the request user (e.g. SalesAgentClient previously matched any agent with a non-null `userId`).

## Medium-term hardening

1. Create a non-owner DB role used by the app.
2. `FORCE ROW LEVEL SECURITY` on sensitive tables.
3. `SET LOCAL app.user_id` (and principal type) per request, then policies that compare against `current_setting('app.user_id')`.

Until those three steps land, **do not assume RLS alone is the security boundary**.
