import { beforeEach, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { prisma } from '@/lib/db';
import { buildMobileBuyerId } from '@/utils/buyerSync';
import { resetDb } from './helpers';

/**
 * Staging-style proof for SEC-05: under role `laku_app` (via SET ROLE), RLS
 * policies must hide cross-tenant Product/Order rows. Uses the privileged
 * test connection + SET ROLE so we never ALTER LOGIN passwords on shared hosts.
 */
async function withLakuAppRole<T>(
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL missing in vitest env');

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(`
      DO $$
      BEGIN
        EXECUTE format('GRANT laku_app TO %I', current_user);
      EXCEPTION
        WHEN duplicate_object THEN NULL;
        WHEN undefined_object THEN
          RAISE EXCEPTION 'laku_app role missing — apply migration 20261206220000_app_role_force_rls';
      END $$;
    `);
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE laku_app');
    try {
      return await fn(client);
    } finally {
      await client.query('ROLLBACK');
    }
  } finally {
    await client.end();
  }
}

async function setAppGuc(
  client: Client,
  userId: number,
  principalType: 'dashboard' | 'marketplace',
) {
  await client.query(`SELECT set_config('app.user_id', $1, true)`, [String(userId)]);
  await client.query(`SELECT set_config('app.principal_type', $1, true)`, [principalType]);
  await client.query(`SELECT set_config('app.bypass_rls', '', true)`);
}

describe('laku_app RLS isolation (staging proof)', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('hides other distributor Product and Order rows under dashboard principal', async () => {
    const distA = await prisma.user.create({
      data: { email: 'rls-a@example.com', password: 'x' },
      select: { id: true },
    });
    const distB = await prisma.user.create({
      data: { email: 'rls-b@example.com', password: 'x' },
      select: { id: true },
    });

    await prisma.product.create({
      data: {
        productId: 'P-RLS-A',
        name: 'Product A',
        description: 'A',
        productType: 'T',
        brand: 'B',
        supplier: 'S',
        status: 'Published',
        itemCategory: 'Default',
        images: [],
        marketplaceStatus: 'Published',
        userId: distA.id,
      },
    });
    await prisma.product.create({
      data: {
        productId: 'P-RLS-B',
        name: 'Product B',
        description: 'B',
        productType: 'T',
        brand: 'B',
        supplier: 'S',
        status: 'Published',
        itemCategory: 'Default',
        images: [],
        marketplaceStatus: 'Published',
        userId: distB.id,
      },
    });

    await prisma.order.create({
      data: {
        orderId: 'LKO-RLS-A',
        orderDate: new Date(),
        orderStatus: 'Pending',
        paymentStatus: 'Unpaid',
        deliveryMethod: 'Seller/Distributor Delivery',
        subtotal: 1000,
        discounts: 0,
        shippingFee: 0,
        totalAmount: 1000,
        paymentTerms: 'Cash on Delivery',
        totalOrders: 1,
        contactPerson: 'A',
        storeName: 'A',
        contactPhone: '1',
        deliveryAddress: 'Addr',
        userId: distA.id,
      },
    });
    await prisma.order.create({
      data: {
        orderId: 'LKO-RLS-B',
        orderDate: new Date(),
        orderStatus: 'Pending',
        paymentStatus: 'Unpaid',
        deliveryMethod: 'Seller/Distributor Delivery',
        subtotal: 2000,
        discounts: 0,
        shippingFee: 0,
        totalAmount: 2000,
        paymentTerms: 'Cash on Delivery',
        totalOrders: 1,
        contactPerson: 'B',
        storeName: 'B',
        contactPhone: '2',
        deliveryAddress: 'Addr',
        userId: distB.id,
      },
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, distA.id, 'dashboard');

      const products = await client.query<{ productId: string }>(
        `SELECT "productId" FROM "Product" ORDER BY "productId"`,
      );
      expect(products.rows.map((r) => r.productId)).toEqual(['P-RLS-A']);

      const orders = await client.query<{ orderId: string }>(
        `SELECT "orderId" FROM "Order" ORDER BY "orderId"`,
      );
      expect(orders.rows.map((r) => r.orderId)).toEqual(['LKO-RLS-A']);

      const foreign = await client.query(
        `SELECT "orderId" FROM "Order" WHERE "orderId" = $1`,
        ['LKO-RLS-B'],
      );
      expect(foreign.rowCount).toBe(0);
    });
  });

  it('marketplace principal sees own Active membership orders only', async () => {
    const distributor = await prisma.user.create({
      data: { email: 'rls-mp-dist@example.com', password: 'x' },
      select: { id: true },
    });
    const otherDist = await prisma.user.create({
      data: { email: 'rls-mp-other@example.com', password: 'x' },
      select: { id: true },
    });
    const buyer = await prisma.marketplaceUser.create({
      data: {
        username: 'rls_mp_buyer',
        phone: '+620000009903',
        email: 'rls_mp_buyer@example.com',
        name: 'RLS Buyer',
        storeName: 'Store',
        chosenAddress: 'Addr',
      },
      select: { id: true },
    });

    const membershipBuyerId = buildMobileBuyerId(buyer.id, distributor.id);
    await prisma.buyer.create({
      data: {
        buyerId: membershipBuyerId,
        owner: 'RLS Buyer',
        email: 'rls_mp_buyer@example.com',
        phone: '+620000009903',
        storeName: 'Store',
        businessType: 'Retail',
        address: 'Addr',
        status: 'Active',
        userId: distributor.id,
      },
    });

    await prisma.order.create({
      data: {
        orderId: 'LKO-RLS-MP-OWN',
        orderDate: new Date(),
        orderStatus: 'Pending',
        paymentStatus: 'Unpaid',
        deliveryMethod: 'Seller/Distributor Delivery',
        subtotal: 1000,
        discounts: 0,
        shippingFee: 0,
        totalAmount: 1000,
        paymentTerms: 'Cash on Delivery',
        totalOrders: 1,
        contactPerson: 'Buyer',
        storeName: 'Store',
        contactPhone: '+620000009903',
        deliveryAddress: 'Addr',
        userId: distributor.id,
        buyerId: membershipBuyerId,
      },
    });
    await prisma.order.create({
      data: {
        orderId: 'LKO-RLS-MP-OTHER',
        orderDate: new Date(),
        orderStatus: 'Pending',
        paymentStatus: 'Unpaid',
        deliveryMethod: 'Seller/Distributor Delivery',
        subtotal: 2000,
        discounts: 0,
        shippingFee: 0,
        totalAmount: 2000,
        paymentTerms: 'Cash on Delivery',
        totalOrders: 1,
        contactPerson: 'Other',
        storeName: 'Other',
        contactPhone: '9',
        deliveryAddress: 'Addr',
        userId: otherDist.id,
        buyerId: null,
      },
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, buyer.id, 'marketplace');

      const orders = await client.query<{ orderId: string }>(
        `SELECT "orderId" FROM "Order" ORDER BY "orderId"`,
      );
      expect(orders.rows.map((r) => r.orderId)).toEqual(['LKO-RLS-MP-OWN']);
    });
  });

  it('restricts MarketplaceUser profile rows to the authenticated marketplace principal', async () => {
    const buyerA = await prisma.marketplaceUser.create({
      data: { username: 'rls_profile_a', phone: '+620000009911', email: 'rls-profile-a@example.com', name: 'Buyer A' },
      select: { id: true },
    });
    const buyerB = await prisma.marketplaceUser.create({
      data: { username: 'rls_profile_b', phone: '+620000009912', email: 'rls-profile-b@example.com', name: 'Buyer B' },
      select: { id: true },
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, buyerA.id, 'marketplace');
      const visible = await client.query<{ id: number }>(
        'SELECT id FROM "MarketplaceUser" ORDER BY id',
      );
      expect(visible.rows.map((row) => row.id)).toEqual([buyerA.id]);
      const foreign = await client.query(
        'SELECT id FROM "MarketplaceUser" WHERE id = $1',
        [buyerB.id],
      );
      expect(foreign.rowCount).toBe(0);
    });
  });

  it('restricts Address rows to the authenticated marketplace user', async () => {
    const buyerA = await prisma.marketplaceUser.create({
      data: { username: 'rls_address_a', phone: '+620000009921', email: 'rls-address-a@example.com' },
      select: { id: true },
    });
    const buyerB = await prisma.marketplaceUser.create({
      data: { username: 'rls_address_b', phone: '+620000009922', email: 'rls-address-b@example.com' },
      select: { id: true },
    });
    await prisma.address.createMany({
      data: [
        { userId: buyerA.id, fullName: 'A', phone: '+620000009921', address: 'A street', label: 'Home' },
        { userId: buyerB.id, fullName: 'B', phone: '+620000009922', address: 'B street', label: 'Home' },
      ],
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, buyerA.id, 'marketplace');
      const visible = await client.query<{ userId: number }>(
        'SELECT "userId" FROM "Address" ORDER BY "userId"',
      );
      expect(visible.rows.map((row) => row.userId)).toEqual([buyerA.id]);
    });
  });

  it('returns no tenant rows when app.user_id GUC is unset', async () => {
    const dist = await prisma.user.create({
      data: { email: 'rls-empty@example.com', password: 'x' },
      select: { id: true },
    });
    await prisma.product.create({
      data: {
        productId: 'P-RLS-EMPTY',
        name: 'Hidden',
        description: 'H',
        productType: 'T',
        brand: 'B',
        supplier: 'S',
        status: 'Published',
        itemCategory: 'Default',
        images: [],
        marketplaceStatus: 'Published',
        userId: dist.id,
      },
    });

    await withLakuAppRole(async (client) => {
      await client.query(`SELECT set_config('app.user_id', '', true)`);
      await client.query(`SELECT set_config('app.principal_type', 'dashboard', true)`);
      const products = await client.query(`SELECT "productId" FROM "Product"`);
      expect(products.rowCount).toBe(0);
    });
  });
});
