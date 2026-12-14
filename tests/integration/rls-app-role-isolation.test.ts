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
  principalType: 'dashboard' | 'marketplace' | 'sales',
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

  it('sales principal sees own distributor Product/Order rows only', async () => {
    const distA = await prisma.user.create({
      data: { email: 'rls-sales-a@example.com', password: 'x' },
      select: { id: true },
    });
    const distB = await prisma.user.create({
      data: { email: 'rls-sales-b@example.com', password: 'x' },
      select: { id: true },
    });
    await prisma.product.create({
      data: {
        productId: 'P-RLS-SALES-A',
        name: 'Sales A',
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
        productId: 'P-RLS-SALES-B',
        name: 'Sales B',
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

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, distA.id, 'sales');
      const products = await client.query<{ productId: string }>(
        `SELECT "productId" FROM "Product" ORDER BY "productId"`,
      );
      expect(products.rows.map((r) => r.productId)).toEqual(['P-RLS-SALES-A']);
    });
  });

  it('MarketplaceUser and Address are owner-scoped for marketplace principal', async () => {
    const a = await prisma.marketplaceUser.create({
      data: {
        username: 'rls_mp_a',
        phone: '+620000009901',
        email: 'rls_mp_a@example.com',
        name: 'A',
        storeName: 'A',
        chosenAddress: 'Addr',
      },
      select: { id: true },
    });
    const b = await prisma.marketplaceUser.create({
      data: {
        username: 'rls_mp_b',
        phone: '+620000009902',
        email: 'rls_mp_b@example.com',
        name: 'B',
        storeName: 'B',
        chosenAddress: 'Addr',
      },
      select: { id: true },
    });
    await prisma.address.create({
      data: {
        userId: a.id,
        fullName: 'A',
        phone: '+620000009901',
        address: 'Addr A',
        label: 'Home',
      },
    });
    await prisma.address.create({
      data: {
        userId: b.id,
        fullName: 'B',
        phone: '+620000009902',
        address: 'Addr B',
        label: 'Home',
      },
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, a.id, 'marketplace');
      const users = await client.query<{ id: number }>(`SELECT id FROM "MarketplaceUser" ORDER BY id`);
      expect(users.rows.map((r) => r.id)).toEqual([a.id]);
      const addrs = await client.query<{ userId: number }>(
        `SELECT "userId" FROM "Address" ORDER BY "userId"`,
      );
      expect(addrs.rows.map((r) => r.userId)).toEqual([a.id]);
    });
  });

  it('Supplier rows are tenant-scoped for dashboard principal', async () => {
    const distA = await prisma.user.create({
      data: { email: 'rls-sup-a@example.com', password: 'x' },
      select: { id: true },
    });
    const distB = await prisma.user.create({
      data: { email: 'rls-sup-b@example.com', password: 'x' },
      select: { id: true },
    });
    await prisma.supplier.create({
      data: {
        supplierId: 'SUP-RLS-A',
        name: 'A',
        contact: 'A',
        email: 'a@example.com',
        phone: '1',
        businessType: 'T',
        address: 'Addr',
        status: 'Active',
        userId: distA.id,
      },
    });
    await prisma.supplier.create({
      data: {
        supplierId: 'SUP-RLS-B',
        name: 'B',
        contact: 'B',
        email: 'b@example.com',
        phone: '2',
        businessType: 'T',
        address: 'Addr',
        status: 'Active',
        userId: distB.id,
      },
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, distA.id, 'dashboard');
      const rows = await client.query<{ supplierId: string }>(
        `SELECT "supplierId" FROM "Supplier" ORDER BY "supplierId"`,
      );
      expect(rows.rows.map((r) => r.supplierId)).toEqual(['SUP-RLS-A']);
    });
  });
});
