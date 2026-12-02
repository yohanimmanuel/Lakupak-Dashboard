import { describe, beforeEach, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { marketplaceResolvers } from '@/app/api/graphql/modules/marketplace/resolvers';
import { resetDb } from './helpers';

const OWN_PO = 'You can only change products in your own PO.';

/** Buyer rows use MarketplaceUser.id. Sales rows use SalesAgent.loginId and leave userId empty. */
type CartActor = { id: number; type: 'marketplace' | 'sales' };

const actorKinds = [
  { key: 'buyer', type: 'marketplace' },
  { key: 'sales', type: 'sales' },
] as const;

let phoneSerial = 0;

function nextPhone() {
  phoneSerial += 1;
  return `+6281000${String(phoneSerial).padStart(6, '0')}`;
}

async function createActor(kind: (typeof actorKinds)[number]['key']): Promise<CartActor> {
  if (kind === 'buyer') {
    const user = await prisma.marketplaceUser.create({
      data: { username: `cart_auth_buyer_${phoneSerial}`, phone: nextPhone() },
      select: { id: true },
    });
    return { id: user.id, type: 'marketplace' };
  }

  const agent = await prisma.salesAgent.create({
    data: { name: `Cart auth sales ${phoneSerial}` },
    select: { loginId: true },
  });
  return { id: agent.loginId, type: 'sales' };
}

function cartRow(owner: CartActor, productId: string) {
  return {
    userId: owner.type === 'marketplace' ? owner.id : null,
    salesLoginId: owner.type === 'sales' ? owner.id : null,
    productId,
    productData: {},
    activityType: 'cart',
    metadata: { quantity: 1, selected: true },
  };
}

describe('marketplace cart mutations - auth/ownership', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('rejects updateCartItem when unauthenticated', async () => {
    const res = await marketplaceResolvers.Mutation.updateCartItem(
      undefined,
      { input: { cartItemId: 123, quantity: 2 } },
      {},
    );
    expect(res).toEqual({ success: false, cartItem: null, message: 'Unauthorized' });
  });

  it.each(actorKinds)(
    'rejects removeCartItem when the PO belongs to another %s',
    async ({ key, type }) => {
      const owner = await createActor(key);
      const other = await createActor(key);
      const item = await prisma.userActivity.create({
        data: cartRow(owner, `P-remove-${key}`),
        select: { id: true },
      });

      const res = await marketplaceResolvers.Mutation.removeCartItem(
        undefined,
        { cartItemId: item.id },
        { user: { id: other.id, type } },
      );

      expect(res).toEqual({ success: false, cartItem: null, message: OWN_PO });
    },
  );

  it.each(actorKinds)(
    'rejects updateCartItem when the PO belongs to another %s',
    async ({ key, type }) => {
      const owner = await createActor(key);
      const other = await createActor(key);
      const item = await prisma.userActivity.create({
        data: cartRow(owner, `P-update-${key}`),
        select: { id: true },
      });

      const res = await marketplaceResolvers.Mutation.updateCartItem(
        undefined,
        { input: { cartItemId: item.id, quantity: 5 } },
        { user: { id: other.id, type } },
      );

      expect(res).toEqual({ success: false, cartItem: null, message: OWN_PO });
    },
  );

  it('rejects a buyer and a salesman changing each other\'s PO', async () => {
    const buyer = await createActor('buyer');
    const sales = await createActor('sales');
    const buyerItem = await prisma.userActivity.create({
      data: cartRow(buyer, 'P-buyer'),
      select: { id: true },
    });
    const salesItem = await prisma.userActivity.create({
      data: cartRow(sales, 'P-sales'),
      select: { id: true },
    });

    const buyerOnSalesCart = await marketplaceResolvers.Mutation.removeCartItem(
      undefined,
      { cartItemId: salesItem.id },
      { user: { id: buyer.id, type: buyer.type } },
    );
    const salesOnBuyerCart = await marketplaceResolvers.Mutation.updateCartItem(
      undefined,
      { input: { cartItemId: buyerItem.id, quantity: 4 } },
      { user: { id: sales.id, type: sales.type } },
    );

    expect(buyerOnSalesCart).toEqual({ success: false, cartItem: null, message: OWN_PO });
    expect(salesOnBuyerCart).toEqual({ success: false, cartItem: null, message: OWN_PO });
  });
});
