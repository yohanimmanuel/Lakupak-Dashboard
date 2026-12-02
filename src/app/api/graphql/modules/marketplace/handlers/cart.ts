import type { Prisma } from '@/lib/db';
import { prisma } from '../../common/prisma';
import { applySegmentPricesToMarketplaceProductSnapshot } from '@/utils/marketplaceSegmentPrice';

export type CartOwner = {
  userId: number | null;
  salesLoginId: number | null;
};

function cartOwnerWhere(owner: CartOwner) {
  return owner.salesLoginId
    ? { salesLoginId: owner.salesLoginId, userId: null }
    : { userId: owner.userId, salesLoginId: null };
}

function cartActorId(row: { userId: number | null; salesLoginId?: number | null }): number {
  return row.userId ?? row.salesLoginId ?? 0;
}

export type SalesCartBuyer = {
  buyerId: string;
  storeName: string;
  owner: string;
  address: string;
  phone: string;
  businessType: string;
};

function readMetaBuyerId(metadata: unknown): string {
  if (!metadata || typeof metadata !== 'object') return '';
  const buyerId = (metadata as { buyerId?: unknown }).buyerId;
  return typeof buyerId === 'string' ? buyerId.trim() : '';
}

function salesBuyerMetadata(buyer: SalesCartBuyer | null | undefined): Record<string, string> {
  if (!buyer) return {};
  return {
    buyerId: buyer.buyerId,
    buyerStoreName: buyer.storeName,
    buyerOwner: buyer.owner,
    buyerAddress: buyer.address,
    buyerPhone: buyer.phone,
  };
}

export const fetchMobileCart = async (
  owner: CartOwner,
  distributorId: number | null,
  segmentBusinessType?: string | null,
) => {
  // Fetch all cart items from database (keeping unpublished products in DB for history)
  const cartItems = await prisma.userActivity.findMany({
    where: {
      ...cartOwnerWhere(owner),
      activityType: 'cart',
    },
    orderBy: { createdAt: 'desc' },
  });

  // Get productIds from cart items
  const productIds = cartItems.map(item => item.productId);

  const publishedProducts =
    distributorId && productIds.length > 0
      ? await prisma.product.findMany({
        where: {
          productId: { in: productIds },
          status: 'Published',
          marketplaceStatus: 'Published',
          userId: distributorId,
        },
        select: {
          productId: true
        }
      })
      : [];

  const publishedProductIds = new Set(publishedProducts.map(p => p.productId));

  // Filter cart items to only show published products
  // Unpublished products stay in DB but are hidden from cart
  const visibleCartItems = cartItems.filter(item => publishedProductIds.has(item.productId));

  const segmentByBuyer = new Map<string, string | null>();
  if (owner.salesLoginId && distributorId) {
    const buyerIds = [...new Set(visibleCartItems.map((item) => readMetaBuyerId(item.metadata)).filter(Boolean))];
    if (buyerIds.length > 0) {
      const buyers = await prisma.buyer.findMany({
        where: { buyerId: { in: buyerIds }, userId: distributorId },
        select: { buyerId: true, businessType: true },
      });
      for (const buyer of buyers) {
        segmentByBuyer.set(buyer.buyerId, buyer.businessType || null);
      }
    }
  }

  const items = await Promise.all(
    visibleCartItems.map(async (item) => {
      let productData = item.productData as Record<string, unknown>;
      if (distributorId) {
        const refreshed = await applySegmentPricesToMarketplaceProductSnapshot(
          productData,
          item.productId,
          owner.userId ?? 0,
          distributorId,
          prisma,
          owner.salesLoginId
            ? segmentByBuyer.get(readMetaBuyerId(item.metadata)) ?? segmentBusinessType ?? null
            : undefined,
        );
        productData = refreshed;
        if (JSON.stringify(refreshed) !== JSON.stringify(item.productData)) {
          await prisma.userActivity.update({
            where: { id: item.id },
            data: { productData: refreshed as Prisma.InputJsonValue },
          });
        }
      }
      return {
        id: item.id,
        userId: cartActorId(item),
        productId: item.productId,
        productData: productData as Prisma.InputJsonValue,
        activityType: item.activityType,
        metadata: item.metadata as Prisma.InputJsonValue | null,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      };
    }),
  );

  return {
    items,
    success: true
  };
};

export const addToCart = async (args: {
  userId: number;
  salesLoginId?: number | null;
  distributorId?: number | null;
  segmentBusinessType?: string | null;
  productId: string;
  productData: Record<string, unknown>;
  quantity?: number;
  variant?: string;
  packageType?: string;
  piecesPerPackage?: number;
  buyerId?: string | null;
  buyer?: SalesCartBuyer | null;
}) => {
  const { productId, quantity = 1, variant = 'Default', packageType = 'Pieces', piecesPerPackage = 1 } = args;
  const buyerId = args.buyer?.buyerId?.trim() || '';
  const owner: CartOwner = args.salesLoginId
    ? { userId: null, salesLoginId: args.salesLoginId }
    : { userId: args.userId, salesLoginId: null };
  let productData = args.productData;
  if (args.distributorId) {
    productData = await applySegmentPricesToMarketplaceProductSnapshot(
      productData,
      productId,
      owner.userId ?? 0,
      args.distributorId,
      prisma,
      owner.salesLoginId ? args.buyer?.businessType ?? args.segmentBusinessType ?? null : undefined,
    );
  }

  return prisma.$transaction(async (tx) => {
    // Match explicit stock-level metadata in the database first. Older cart
    // records predate packageType/piecesPerPackage and represent Pieces / 1.
    let existingItem = await tx.userActivity.findFirst({
      where: {
        ...cartOwnerWhere(owner),
        productId,
        activityType: 'cart',
        AND: [
          { metadata: { path: ['variant'], equals: variant } },
          { metadata: { path: ['packageType'], equals: packageType } },
          { metadata: { path: ['piecesPerPackage'], equals: piecesPerPackage } },
          ...(owner.salesLoginId ? [{ metadata: { path: ['buyerId'], equals: buyerId } }] : []),
        ],
      },
    });

    if (!existingItem && packageType === 'Pieces' && piecesPerPackage === 1) {
      const candidates = await tx.userActivity.findMany({
        where: {
          ...cartOwnerWhere(owner),
          productId,
          activityType: 'cart',
          metadata: { path: ['variant'], equals: variant },
        },
      });
      existingItem = candidates.find((candidate) => {
        const saved = candidate.metadata as {
          packageType?: string;
          piecesPerPackage?: number;
        } | null;
        const savedBuyerId = typeof saved === 'object' && saved && 'buyerId' in saved
          ? String((saved as { buyerId?: string }).buyerId || '')
          : '';
        return (saved?.packageType ?? 'Pieces') === 'Pieces' &&
          (saved?.piecesPerPackage ?? 1) === 1 &&
          (!owner.salesLoginId || savedBuyerId === buyerId);
      }) ?? null;
    }

    let item: Awaited<ReturnType<typeof tx.userActivity.create>> | Awaited<ReturnType<typeof tx.userActivity.update>>;
    let message = 'Item added to cart';

    if (existingItem) {
      const metadata = (existingItem.metadata as { quantity?: number; variant?: string; selected?: boolean; packageType?: string; piecesPerPackage?: number }) || {};
      const currentQuantity = metadata.quantity || 1;
      const sameLevel = (metadata.packageType ?? 'Pieces') === packageType && (metadata.piecesPerPackage ?? 1) === piecesPerPackage;

      item = await tx.userActivity.update({
        where: { id: existingItem.id },
        data: {
          productData: productData as Prisma.InputJsonValue,
          metadata: {
            quantity: sameLevel ? currentQuantity + quantity : quantity,
            variant: variant,
            packageType,
            piecesPerPackage,
            selected: true,
            ...salesBuyerMetadata(args.buyer),
          },
          updatedAt: new Date(),
        },
      });
      message = 'Cart item quantity updated';
    } else {
      item = await tx.userActivity.create({
        data: {
          userId: owner.userId,
          salesLoginId: owner.salesLoginId,
          productId,
          productData: productData as Prisma.InputJsonValue,
          activityType: 'cart',
          metadata: {
            quantity,
            variant,
            packageType,
            piecesPerPackage,
            selected: true,
            ...salesBuyerMetadata(args.buyer),
          } as Prisma.InputJsonValue,
        },
      });
    }

    // Record a permanent "add to cart" event for analytics (never deleted on remove)
    await tx.userActivity.create({
      data: {
        userId: owner.userId,
        salesLoginId: owner.salesLoginId,
        productId,
        productData: productData as Prisma.InputJsonValue,
        activityType: 'cart_added',
        metadata: { quantity, variant } as Prisma.InputJsonValue,
      },
    });

    return {
      success: true,
      cartItem: {
        id: item.id,
        userId: cartActorId(owner),
        productId: item.productId,
        productData: item.productData as Prisma.InputJsonValue,
        activityType: item.activityType,
        metadata: item.metadata as Prisma.InputJsonValue | null,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      },
      message,
    };
  });
};

export const updateCartItem = async (args: {
  cartItemId: number;
  quantity?: number;
  selected?: boolean;
}) => {
  const { cartItemId, quantity, selected } = args;

  const existingItem = await prisma.userActivity.findUnique({
    where: { id: cartItemId }
  });

  if (!existingItem) {
    throw new Error('Cart item not found');
  }

  const metadata = (existingItem.metadata as Record<string, unknown>) || {};
  const updatedMetadata = { ...metadata };
  if (quantity !== undefined) updatedMetadata.quantity = quantity;
  if (selected !== undefined) updatedMetadata.selected = selected;

  const updatedItem = await prisma.userActivity.update({
    where: { id: cartItemId },
    data: {
      metadata: updatedMetadata as Prisma.InputJsonValue,
      updatedAt: new Date()
    }
  });

  return {
    success: true,
    cartItem: {
      id: updatedItem.id,
      userId: cartActorId(updatedItem),
      productId: updatedItem.productId,
      productData: updatedItem.productData as Record<string, unknown>,
      activityType: updatedItem.activityType,
      metadata: updatedItem.metadata as Record<string, unknown> | null,
      createdAt: updatedItem.createdAt.toISOString(),
      updatedAt: updatedItem.updatedAt.toISOString(),
    },
    message: 'Cart item updated'
  };
};

export const removeCartItem = async (cartItemId: number) => {
  const item = await prisma.userActivity.findUnique({
    where: { id: cartItemId }
  });

  if (!item) {
    return {
      success: false,
      cartItem: null,
      message: 'Cart item not found',
    };
  }

  if (item && item.activityType === 'cart') {
    // Record abandonment only when user actually removes from cart (not when they purchase)
    await prisma.userActivity.create({
      data: {
        userId: item.userId,
        salesLoginId: item.salesLoginId,
        productId: item.productId,
        productData: item.productData as Prisma.InputJsonValue,
        activityType: 'cart_abandoned',
        metadata: item.metadata as Prisma.InputJsonValue
      }
    });
  }

  await prisma.userActivity.delete({
    where: { id: cartItemId }
  });

  return {
    success: true,
    cartItem: null,
    message: 'Cart item removed'
  };
};

export const clearCart = async (
  owner: CartOwner,
  options?: { trackAbandonment?: boolean }
) => {
  const trackAbandonment = options?.trackAbandonment !== false;

  const cartItems = await prisma.userActivity.findMany({
    where: {
      ...cartOwnerWhere(owner),
      activityType: 'cart'
    }
  });

  // Record abandonment only when the cart is cleared manually — not after checkout
  if (trackAbandonment) {
    for (const item of cartItems) {
      await prisma.userActivity.create({
        data: {
          userId: item.userId,
          salesLoginId: item.salesLoginId,
          productId: item.productId,
          productData: item.productData as Prisma.InputJsonValue,
          activityType: 'cart_abandoned',
          metadata: item.metadata as Prisma.InputJsonValue
        }
      });
    }
  }

  await prisma.userActivity.deleteMany({
    where: {
      ...cartOwnerWhere(owner),
      activityType: 'cart'
    }
  });

  return {
    success: true,
    cartItem: null,
    message: 'Cart cleared'
  };
};
