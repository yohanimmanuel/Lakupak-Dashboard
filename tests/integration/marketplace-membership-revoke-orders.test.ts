import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { ensureMarketplaceMembership } from '@/lib/marketplace/access';
import { signAccessToken } from '@/lib/jwt';
import { createMobileMarketplaceOrders, getMobileMarketplaceOrders } from '@/services/mobileOrders/mobileOrdersService';
import { getOrdersHandler } from '@/services/orders/getOrders';
import { buildMobileBuyerId } from '@/utils/buyerSync';
import {
  activateTestMarketplaceMembership,
  ensureIntegrationAuthEnv,
  makeAuthenticatedMarketplacePostRequest,
  resetDb,
} from './helpers';

function marketplaceGet(url: string, marketplaceUserId: number, distributorId: number) {
  ensureIntegrationAuthEnv();
  const token = signAccessToken({
    sub: marketplaceUserId,
    type: 'marketplace',
    distributorId,
    tv: 0,
  });
  return new NextRequest(
    new Request(url, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        'x-forwarded-for': '127.0.0.1',
      },
    }),
  );
}

describe('marketplace orders after membership revoke', () => {
  beforeEach(async () => {
    ensureIntegrationAuthEnv();
    await resetDb();
  });

  it('hides list, blocks create, and denies detail after buyer is Inactive', async () => {
    const distributor = await prisma.user.create({
      data: { email: 'dist-revoke@example.com', password: 'x' },
      select: { id: true },
    });
    const buyer = await prisma.marketplaceUser.create({
      data: {
        username: 'buyer_revoke',
        phone: '+620000009901',
        email: 'buyer_revoke@example.com',
        name: 'Buyer Revoke',
        storeName: 'Revoke Store',
        chosenAddress: 'Address',
      },
      select: { id: true },
    });

    const product = await prisma.product.create({
      data: {
        productId: 'P-REVOKE-1',
        name: 'Revoke Product',
        description: 'Test',
        productType: 'TestType',
        brand: 'TestBrand',
        supplier: 'TestSupplier',
        status: 'Published',
        catalogName: 'Default',
        images: [],
        marketplaceStatus: 'Published',
        userId: distributor.id,
      },
      select: { id: true, productId: true, name: true },
    });
    const variant = await prisma.variantOption.create({
      data: {
        productId: product.id,
        variantName: 'Default',
        attributes: {},
        sku: 'SKU-REVOKE-1',
        purchasePrice: 1000,
        sellingPrice: 2000,
        originalSellingPrice: 2000,
        moq: 1,
        stockQuantity: 50,
        lowStockThreshold: 0,
        stockStatus: 'In Stock',
        isDefault: true,
        isActive: true,
      },
      select: { id: true },
    });

    const membership = await ensureMarketplaceMembership(buyer.id, distributor.id);
    expect(membership).toEqual({ ok: true, access: 'pending' });
    await activateTestMarketplaceMembership(buyer.id, distributor.id);

    const orderId = 'LKO-REVOKE-1';
    const createRes = await createMobileMarketplaceOrders(
      makeAuthenticatedMarketplacePostRequest(
        'http://localhost/api/mobile/orders',
        {
          orderId,
          orderDate: new Date().toISOString(),
          orderItems: [
            {
              productId: product.productId,
              quantity: 1,
              priceAtPurchase: '2000',
              subtotal: '2000',
              packageQuantity: 1,
              piecesPerPackage: 1,
              productName: product.name,
              productSku: 'SKU-REVOKE-1',
              variantId: variant.id,
              category: 'TestType',
            },
          ],
          discounts: 0,
          shippingFee: 0,
          contactPerson: 'Buyer',
          storeName: 'Revoke Store',
          contactPhone: '+620000009901',
          customerEmail: 'buyer_revoke@example.com',
          deliveryAddress: 'Address',
        },
        buyer.id,
        distributor.id,
      ),
      buyer.id,
    );
    expect(createRes.status).toBeLessThan(300);

    const detailBefore = await getOrdersHandler(
      marketplaceGet(`http://localhost/api/orders?id=${orderId}`, buyer.id, distributor.id),
    );
    expect(detailBefore.status).toBe(200);

    await prisma.buyer.update({
      where: { buyerId: buildMobileBuyerId(buyer.id, distributor.id) },
      data: { status: 'Inactive' },
    });

    const listAfter = await getMobileMarketplaceOrders(
      marketplaceGet(
        `http://localhost/api/mobile/orders?userId=${buyer.id}`,
        buyer.id,
        distributor.id,
      ),
      buyer.id,
    );
    expect(listAfter.status).toBe(200);
    const listBody = (await listAfter.json()) as { orders?: unknown[] };
    expect(Array.isArray(listBody.orders) ? listBody.orders.length : -1).toBe(0);

    const createAfter = await createMobileMarketplaceOrders(
      makeAuthenticatedMarketplacePostRequest(
        'http://localhost/api/mobile/orders',
        {
          orderId: 'LKO-REVOKE-2',
          orderDate: new Date().toISOString(),
          orderItems: [
            {
              productId: product.productId,
              quantity: 1,
              priceAtPurchase: '2000',
              subtotal: '2000',
              packageQuantity: 1,
              piecesPerPackage: 1,
              productName: product.name,
              productSku: 'SKU-REVOKE-1',
              variantId: variant.id,
              category: 'TestType',
            },
          ],
          discounts: 0,
          shippingFee: 0,
          contactPerson: 'Buyer',
          storeName: 'Revoke Store',
          contactPhone: '+620000009901',
          customerEmail: 'buyer_revoke@example.com',
          deliveryAddress: 'Address',
        },
        buyer.id,
        distributor.id,
      ),
      buyer.id,
    );
    expect(createAfter.status).toBe(403);

    const detailAfter = await getOrdersHandler(
      marketplaceGet(`http://localhost/api/orders?id=${orderId}`, buyer.id, distributor.id),
    );
    expect(detailAfter.status).toBe(404);
  });
});
