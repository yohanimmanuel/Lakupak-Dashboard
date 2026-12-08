import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { syncBuyerReturnRecordsFromRequest } from '@/lib/clients/buyerReturnRecords';
import { syncOrderToBuyerProfile } from '@/utils/buyerSync';
import { resetDb } from './helpers';

describe('buyer profile after return accept', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('keeps purchase history rows and only adds return qty in return records', async () => {
    const distributor = await prisma.user.create({
      data: { email: 'dist-return-keep@example.com', password: 'x' },
      select: { id: true },
    });

    const buyer = await prisma.buyer.create({
      data: {
        buyerId: 'BUY-RETURN-KEEP-1',
        owner: 'Owner',
        email: 'return-keep@example.com',
        phone: '+620000009902',
        storeName: 'Store',
        businessType: 'Retail',
        address: 'Address',
        status: 'Active',
        userId: distributor.id,
      },
      select: { id: true, buyerId: true },
    });

    const product = await prisma.product.create({
      data: {
        productId: 'P-RETURN-KEEP-1',
        name: 'Teh Botol',
        description: 'Test',
        productType: 'Beverage',
        brand: 'Sosro',
        supplier: 'Supplier',
        status: 'Published',
        itemCategory: 'Default',
        images: [],
        marketplaceStatus: 'Published',
        userId: distributor.id,
      },
      select: { productId: true, name: true },
    });

    const orderId = 'LKO-RETURN-KEEP-1';
    await prisma.order.create({
      data: {
        orderId,
        buyerId: buyer.buyerId,
        userId: distributor.id,
        orderDate: new Date(),
        orderStatus: 'Delivered',
        paymentStatus: 'Unpaid',
        deliveryMethod: 'Seller/Distributor Delivery',
        subtotal: 98000,
        discounts: 0,
        shippingFee: 0,
        totalAmount: 98000,
        paymentTerms: 'Cash on Delivery',
        totalOrders: 1,
        contactPerson: 'Owner',
        storeName: 'Store',
        contactPhone: '+620000009902',
        deliveryAddress: 'Address',
        orderItemsRel: {
          create: {
            productId: product.productId,
            productNameSnapshot: product.name,
            productSkuSnapshot: 'FT450',
            variantNameSnapshot: 'Ukuran: 450ml',
            packageQuantity: 10,
            packageType: 'Pieces',
            piecesPerPackage: 1,
            subtotal: 98000,
          },
        },
      },
    });

    expect(await syncOrderToBuyerProfile(buyer.buyerId, distributor.id)).toBe(true);

    const before = await prisma.buyerRecord.findMany({
      where: { buyerRefId: buyer.id },
      select: { orderNo: true, product: true, totalOrders: true },
    });
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({
      orderNo: orderId,
      product: product.name,
      totalOrders: '10 Pieces',
    });

    await prisma.order.update({
      where: { orderId },
      data: {
        orderStatus: 'Returned',
        returnedAt: new Date(),
        returnCreditAmount: 19600,
      },
    });

    await syncBuyerReturnRecordsFromRequest(prisma, {
      buyerRefId: buyer.id,
      orderNo: orderId,
      returnRequestId: 9001,
      reason: 'partial',
      returnedAt: new Date(),
      items: [
        {
          productNameSnapshot: product.name,
          productId: product.productId,
          productSkuSnapshot: 'FT450',
          variantNameSnapshot: 'Ukuran: 450ml',
          packageType: 'Pieces',
          piecesPerPackage: 1,
          quantityReturned: 2,
          lineCreditAmount: 19600,
        },
      ],
    });

    expect(await syncOrderToBuyerProfile(buyer.buyerId, distributor.id)).toBe(true);

    const afterOrders = await prisma.buyerRecord.findMany({
      where: { buyerRefId: buyer.id },
      select: { orderNo: true, product: true, totalOrders: true, outstanding: true },
    });
    expect(afterOrders).toHaveLength(1);
    expect(afterOrders[0]).toMatchObject({
      orderNo: orderId,
      product: product.name,
      totalOrders: '10 Pieces',
    });
    // Outstanding uses nett after return credit (98000 - 19600).
    expect(Number(afterOrders[0].outstanding)).toBe(78400);

    const returns = await prisma.buyerReturnRecord.findMany({
      where: { buyerRefId: buyer.id },
      select: { orderNo: true, quantityReturned: true, product: true },
    });
    expect(returns).toHaveLength(1);
    expect(returns[0]).toMatchObject({
      orderNo: orderId,
      product: product.name,
      quantityReturned: 2,
    });
  });
});
