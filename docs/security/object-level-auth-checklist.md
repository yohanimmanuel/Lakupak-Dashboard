# Object-level authorization checklist (SEC-09)

Authentication + RLS wrappers do not prove every client-supplied id is authorized. Before claiming an endpoint is safe, verify:

## Orders
- [ ] Detail/update/cancel/return by `orderId` checks distributor `userId` or marketplace Active membership (or sales assigned client).
- [ ] Nested `OrderItem` mutations go through the parent order ownership check.
- [ ] Payment-proof download is scoped to the order owner.

## Buyers / clients
- [ ] Buyer CRUD scoped to distributor `userId`.
- [ ] Sales acting-buyer only allows `SalesAgentClient` assignment for that agent + distributor.
- [ ] Marketplace invite / membership revoke does not leave stale JWT claims as authority (Active-only).

## Products / variants / offers
- [ ] Product and variant writes require owning `Product.userId`.
- [ ] Offer create/update/delete scoped to distributor; marketplace reads only Active membership + offer rules.
- [ ] Assortment / campaign routes do not accept foreign `userId` from the body.

## Sales
- [ ] Sales GraphQL/REST uses `withDashboardAuth` (or sales JWT + distributor membership).
- [ ] Job / schedule / match-candidate ids resolve to the same `distributorId` as the session.
- [ ] Agent client lists never return another distributor’s buyers.

## Admin / company
- [ ] Company and payment-method routes compare authenticated user to requested `userId` / company membership.
- [ ] Platform admin routes stay on system bypass and their own admin session — not dashboard JWT.

## Nested deletes
- [ ] Cascade deletes from UI still pass the parent ownership check before issuing Prisma deletes.

## Final pass
- [ ] Complete [final-regression-checklist.md](./final-regression-checklist.md) after any RLS or auth-boundary change.
- [ ] Buyer marketplace login retested on production `laku_app` before merging auth-helper changes.
