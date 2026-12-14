# Final regression validation (SEC-09 / SEC-10)

Run after RLS / auth changes. Do **not** change buyer marketplace JWT bootstrap (`getAuthenticatedMarketplaceUserId` system-bypass account lookup) without a dedicated buyer login retest on production `laku_app`.

## Automated

- [ ] `npm run check:graphql-auth`
- [ ] `npm run check:system-bypass`
- [ ] `npm run test:rls` (requires migrated DB with `laku_app`)
- [ ] `npm run verify:rls-policies` (DIRECT_URL / owner)
- [ ] `npm run verify:prod-rls-role` with `HEALTH_URL` + `HEALTH_DIAGNOSTICS_TOKEN` against production
- [ ] `npm run test:unit` / existing integration suites for cart, orders, membership revoke

## Manual — Dashboard

- [ ] Login / logout; settings password change scoped to self
- [ ] Company billing / payment methods for own company only
- [ ] Product / offer / buyer CRUD cannot read or mutate another distributor’s ids
- [ ] Navbar glance and home metrics for signed-in distributor

## Manual — Marketplace buyer (closed storefront)

- [ ] Fresh login with referral / existing Active membership loads catalog (not “sign in again”)
- [ ] Categories + featured products for the membership distributor only
- [ ] Cart add / order place / order list for Active membership
- [ ] Revoked membership cannot open order detail or catalog for that distributor
- [ ] Address CRUD only for own `MarketplaceUser`

## Manual — Sales

- [ ] Sales login with distributor referral; catalog for that distributor
- [ ] Acting buyer / assigned clients only; cannot select foreign buyerId
- [ ] Place order as assigned client

## Manual — Registration / recovery

- [ ] Marketplace register + OTP / password reset
- [ ] Dashboard register / forgot password
- [ ] Driver login (system bypass until driver principal exists)

## Manual — Returns / nested ids

- [ ] Return request and payment-proof download scoped to order owner / membership
- [ ] Nested order item updates require parent order ownership

## Sign-off

| Area | Date | Result |
|------|------|--------|
| Automated suite | | |
| Dashboard | | |
| Marketplace buyer | | |
| Sales | | |
| Auth recovery | | |
