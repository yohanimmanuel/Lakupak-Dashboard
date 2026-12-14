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

/** A rejected SQL statement aborts the transaction until rolled back to a savepoint. */
async function expectRlsRejected(client: Client, query: string, params: unknown[]): Promise<void> {
  await client.query('SAVEPOINT expected_rls_denial');
  try {
    await expect(client.query(query, params)).rejects.toThrow(/row-level security|policy/i);
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT expected_rls_denial');
    await client.query('RELEASE SAVEPOINT expected_rls_denial');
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

  it('marketplace principal can SELECT Active-membership distributor User/Company only', async () => {
    const companyA = await prisma.company.create({
      data: { name: 'RLS Co A' },
      select: { id: true },
    });
    const companyB = await prisma.company.create({
      data: { name: 'RLS Co B' },
      select: { id: true },
    });
    const distributor = await prisma.user.create({
      data: { email: 'rls-mp-user-dist@example.com', password: 'x', companyId: companyA.id },
      select: { id: true },
    });
    const otherDist = await prisma.user.create({
      data: { email: 'rls-mp-user-other@example.com', password: 'x', companyId: companyB.id },
      select: { id: true },
    });
    const buyer = await prisma.marketplaceUser.create({
      data: {
        username: 'rls_mp_user_buyer',
        phone: '+620000009904',
        email: 'rls_mp_user_buyer@example.com',
        name: 'RLS User Buyer',
        storeName: 'Store',
        chosenAddress: 'Addr',
      },
      select: { id: true },
    });
    await prisma.buyer.create({
      data: {
        buyerId: buildMobileBuyerId(buyer.id, distributor.id),
        owner: 'RLS User Buyer',
        email: 'rls_mp_user_buyer@example.com',
        phone: '+620000009904',
        storeName: 'Store',
        businessType: 'Retail',
        address: 'Addr',
        status: 'Active',
        userId: distributor.id,
      },
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, buyer.id, 'marketplace');
      const users = await client.query<{ id: number }>(`SELECT id FROM "User" ORDER BY id`);
      expect(users.rows.map((r) => r.id)).toEqual([distributor.id]);
      const companies = await client.query<{ id: number }>(`SELECT id FROM "Company" ORDER BY id`);
      expect(companies.rows.map((r) => r.id)).toEqual([companyA.id]);
      const foreign = await client.query(`SELECT id FROM "User" WHERE id = $1`, [otherDist.id]);
      expect(foreign.rowCount).toBe(0);
    });
  });

  it('AiConversation rows are owner-scoped for dashboard principal', async () => {
    const distA = await prisma.user.create({
      data: { email: 'rls-ai-a@example.com', password: 'x' },
      select: { id: true },
    });
    const distB = await prisma.user.create({
      data: { email: 'rls-ai-b@example.com', password: 'x' },
      select: { id: true },
    });
    const convA = await prisma.aiConversation.create({
      data: { userId: distA.id, title: 'A' },
      select: { id: true },
    });
    await prisma.aiConversation.create({
      data: { userId: distB.id, title: 'B' },
      select: { id: true },
    });
    await prisma.aiMessage.create({
      data: { conversationId: convA.id, role: 'user', content: 'hi' },
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, distA.id, 'dashboard');
      const convs = await client.query<{ id: string }>(
        `SELECT id FROM "AiConversation" ORDER BY id`,
      );
      expect(convs.rows.map((r) => r.id)).toEqual([convA.id]);
      const msgs = await client.query<{ conversationId: string }>(
        `SELECT "conversationId" FROM "AiMessage"`,
      );
      expect(msgs.rows.map((r) => r.conversationId)).toEqual([convA.id]);
    });
  });

  it('FavoriteProduct is scoped via SalesAgent.userId for dashboard principal', async () => {
    const distA = await prisma.user.create({
      data: { email: 'rls-fav-a@example.com', password: 'x' },
      select: { id: true },
    });
    const distB = await prisma.user.create({
      data: { email: 'rls-fav-b@example.com', password: 'x' },
      select: { id: true },
    });
    const productA = await prisma.product.create({
      data: {
        productId: 'P-RLS-FAV-A',
        name: 'Fav A',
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
      select: { id: true },
    });
    const productB = await prisma.product.create({
      data: {
        productId: 'P-RLS-FAV-B',
        name: 'Fav B',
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
      select: { id: true },
    });
    const agentA = await prisma.salesAgent.create({
      data: { name: 'Agent A', userId: distA.id },
      select: { id: true },
    });
    const agentB = await prisma.salesAgent.create({
      data: { name: 'Agent B', userId: distB.id },
      select: { id: true },
    });
    await prisma.favoriteProduct.create({
      data: { salesAgentId: agentA.id, productId: productA.id },
    });
    await prisma.favoriteProduct.create({
      data: { salesAgentId: agentB.id, productId: productB.id },
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, distA.id, 'dashboard');
      const rows = await client.query<{ productId: number }>(
        `SELECT "productId" FROM "FavoriteProduct" ORDER BY "productId"`,
      );
      expect(rows.rows.map((r) => r.productId)).toEqual([productA.id]);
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

  it('dashboard can update manual and Marketplace-linked Buyer rows without recursion', async () => {
    const distributor = await prisma.user.create({
      data: { email: 'rls-buyer-edit-dist@example.com', password: 'x' },
      select: { id: true },
    });
    const mpUser = await prisma.marketplaceUser.create({
      data: {
        username: 'rls_buyer_edit_mp',
        phone: '+620000009905',
        email: 'rls_buyer_edit_mp@example.com',
        name: 'MP',
        storeName: 'MP Store',
        chosenAddress: 'Addr',
      },
      select: { id: true },
    });
    const manualId = `BUY-RLS-MANUAL-${distributor.id}`;
    const linkedId = buildMobileBuyerId(mpUser.id, distributor.id);

    await prisma.buyer.create({
      data: {
        buyerId: manualId,
        owner: 'Manual Owner',
        email: 'manual@example.com',
        phone: '1',
        storeName: 'Manual Store',
        businessType: 'Retail',
        address: 'Addr',
        status: 'Active',
        userId: distributor.id,
      },
    });
    await prisma.buyer.create({
      data: {
        buyerId: linkedId,
        owner: 'Linked Owner',
        email: 'linked@example.com',
        phone: '2',
        storeName: 'Linked Store',
        businessType: 'Retail',
        address: 'Addr',
        status: 'Active',
        userId: distributor.id,
      },
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, distributor.id, 'dashboard');
      const manual = await client.query(
        `UPDATE "Buyer" SET "storeName" = 'Manual Updated' WHERE "buyerId" = $1 RETURNING "storeName"`,
        [manualId],
      );
      expect(manual.rows[0]?.storeName).toBe('Manual Updated');
      const linked = await client.query(
        `UPDATE "Buyer" SET "storeName" = 'Linked Updated', "businessType" = 'Wholesale' WHERE "buyerId" = $1 RETURNING "storeName", "businessType"`,
        [linkedId],
      );
      expect(linked.rows[0]?.storeName).toBe('Linked Updated');
      expect(linked.rows[0]?.businessType).toBe('Wholesale');
    });
  });

  it('marketplace can create Prospect and update Active profile but cannot self-approve', async () => {
    const distributor = await prisma.user.create({
      data: { email: 'rls-buyer-mp-write@example.com', password: 'x' },
      select: { id: true },
    });
    const otherDist = await prisma.user.create({
      data: { email: 'rls-buyer-mp-other@example.com', password: 'x' },
      select: { id: true },
    });
    const mpUser = await prisma.marketplaceUser.create({
      data: {
        username: 'rls_buyer_mp_write',
        phone: '+620000009906',
        email: 'rls_buyer_mp_write@example.com',
        name: 'Writer',
        storeName: 'W Store',
        chosenAddress: 'Addr',
      },
      select: { id: true },
    });
    const prospectId = buildMobileBuyerId(mpUser.id, distributor.id);
    const activeId = buildMobileBuyerId(mpUser.id, otherDist.id);

    await prisma.buyer.create({
      data: {
        buyerId: activeId,
        owner: 'Writer',
        email: 'rls_buyer_mp_write@example.com',
        phone: '+620000009906',
        storeName: 'W Store',
        businessType: 'Retail',
        address: 'Addr',
        status: 'Active',
        userId: otherDist.id,
      },
    });

    await withLakuAppRole(async (client) => {
      await setAppGuc(client, mpUser.id, 'marketplace');

      const created = await client.query(
        `INSERT INTO "Buyer" ("buyerId", owner, email, phone, "storeName", "businessType", address, status, "userId", "updatedAt")
         VALUES ($1, 'Writer', 'rls_buyer_mp_write@example.com', '+620000009906', 'W Store', '', 'Addr', 'Prospect', $2, NOW())
         RETURNING status`,
        [prospectId, distributor.id],
      );
      expect(created.rows[0]?.status).toBe('Prospect');

      await expectRlsRejected(
        client,
        `UPDATE "Buyer" SET status = 'Active' WHERE "buyerId" = $1`,
        [prospectId],
      );

      const profile = await client.query(
        `UPDATE "Buyer" SET "storeName" = 'W Store 2' WHERE "buyerId" = $1 RETURNING "storeName", status`,
        [activeId],
      );
      expect(profile.rows[0]?.storeName).toBe('W Store 2');
      expect(profile.rows[0]?.status).toBe('Active');

      // buyerId suffix claims distributor, userId points at a different tenant
      await expectRlsRejected(
        client,
        `INSERT INTO "Buyer" ("buyerId", owner, email, phone, "storeName", "businessType", address, status, "userId", "updatedAt")
         VALUES ($1, 'X', 'x@example.com', '9', 'X', '', 'A', 'Prospect', $2, NOW())`,
        [buildMobileBuyerId(mpUser.id, distributor.id), otherDist.id],
      );
    });
  });
});
