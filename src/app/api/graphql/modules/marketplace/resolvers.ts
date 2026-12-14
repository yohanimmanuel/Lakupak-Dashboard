import { fetchMarketplaceUserProfile, updateMarketplaceUser } from './handlers/user';
import {
  fetchMarketplaceAddresses,
  createMarketplaceAddress,
  updateMarketplaceAddress,
  deleteMarketplaceAddress,
} from './handlers/addresses';
import { fetchMarketplaceProducts } from '@/app/api/graphql/modules/marketplace/handlers/products';
import { fetchMobileCart, addToCart, updateCartItem, removeCartItem, clearCart, type CartOwner } from './handlers/cart';
import { fetchMobileUserActivity, addUserActivity, deleteUserActivity } from './handlers/activity';
import { fetchMobileOrders } from './handlers/orders';
import {
  fetchMobileSearchHistory,
  addSearchHistory,
  removeSearchHistory,
  clearSearchHistory,
} from './handlers/searchHistory';
import { GraphQLError } from 'graphql';
import { prisma } from '../common/prisma';
import { isMarketplaceMember } from '@/lib/marketplace/access';
import { getAssignedBuyer, salesSegmentBusinessType } from '@/lib/sales/marketplaceSession';
import { isSoldOnMarketplace, normalizeStockLevels } from '@/utils/stockUtils';
import {
  getContextUser,
  requireMarketplaceActor,
  requireMarketplaceUser,
  withMarketplaceAuth,
} from '../common/auth';

function activityOwner(ctx: unknown, userId: number) {
  const actor = requireMarketplaceActor(ctx, userId);
  return actor.kind === 'sales'
    ? { salesLoginId: actor.loginId, userId: null as number | null }
    : { userId: actor.userId, salesLoginId: null as number | null };
}

function cartOwner(ctx: unknown, userId: number): CartOwner {
  const actor = requireMarketplaceActor(ctx, userId);
  return actor.kind === 'sales'
    ? { userId: null, salesLoginId: actor.loginId }
    : { userId: actor.userId, salesLoginId: null };
}

async function salesCartSegment(ctx: unknown): Promise<string | null> {
  const user = getContextUser(ctx);
  if (!user || user.type !== 'sales' || !user.salesAgentId || !user.distributorId || !user.buyerId) {
    return null;
  }
  return salesSegmentBusinessType({
    loginId: user.id,
    salesAgentId: user.salesAgentId,
    name: '',
    email: '',
    distributorId: user.distributorId,
    buyerId: user.buyerId,
    buyer: null,
  });
}

export const marketplaceResolvers = {
  Query: {
    marketplaceUser: (_: unknown, args: { userId: number }, ctx: unknown) => {
      requireMarketplaceUser(ctx, args.userId);
      return fetchMarketplaceUserProfile(args.userId);
    },
    marketplaceAddresses: async (_: unknown, args: { userId: number }, ctx: unknown) => {
      requireMarketplaceUser(ctx, args.userId);
      return {
        success: true,
        addresses: await fetchMarketplaceAddresses(args.userId),
      };
    },
    mobileMarketplaceProducts: async (
      _: unknown,
      args: Parameters<typeof fetchMarketplaceProducts>[0] & { buyerId?: string | null },
      ctx: unknown,
    ) => {
      // Closed storefront: the referral code used at sign-in selects this session's distributor.
      const user = getContextUser(ctx);
      if (!user || (user.type !== 'marketplace' && user.type !== 'sales')) {
        throw new GraphQLError('Sign in with your distributor referral code to view products', {
          extensions: { code: 'UNAUTHENTICATED' },
        });
      }
      if (user.type === 'sales') {
        const salesDistributorId = user.distributorId;
        if (!user.salesAgentId || !salesDistributorId) {
          throw new GraphQLError('Sign in with your distributor referral code to view products', {
            extensions: { code: 'UNAUTHENTICATED' },
          });
        }
        const requestedBuyerId = typeof args.buyerId === 'string' ? args.buyerId.trim() : '';
        let segmentBusinessType: string | null = null;
        if (requestedBuyerId) {
          const assigned = await getAssignedBuyer(user.salesAgentId, salesDistributorId, requestedBuyerId);
          if (!assigned) {
            throw new GraphQLError('That client is not assigned to you.', {
              extensions: { code: 'FORBIDDEN' },
            });
          }
          segmentBusinessType = assigned.businessType || null;
        }
        const { buyerId: _ignoredBuyerId, ...catalogArgs } = args;
        const { runWithDbSecurityContext } = await import('@/lib/db');
        // Re-bind GUCs in this resolver: Vercel/serverless can drop outer ALS mid-Apollo.
        return runWithDbSecurityContext(
          {
            userId: salesDistributorId,
            principalType: 'sales',
            bypassRls: false,
            skipRateLimit: true,
            storefrontDistributorId: salesDistributorId,
          },
          () =>
            fetchMarketplaceProducts({
              ...catalogArgs,
              distributorIds: [salesDistributorId],
              segmentBusinessType,
            }),
        );
      }
      // Closed storefront requires a distributor scope. Fall back to ALS stash /
      // membership re-resolve when Apollo context missed distributorId.
      const { getDbSecurityContext, runWithDbSecurityContext } = await import('@/lib/db');
      let distributorIds = user.distributorId ? [user.distributorId] : [];
      if (distributorIds.length === 0) {
        const stashed = getDbSecurityContext()?.storefrontDistributorId;
        if (typeof stashed === 'number' && stashed > 0) {
          distributorIds = [stashed];
        } else {
          const { activeStorefrontDistributorId } = await import('@/lib/marketplace/access');
          const resolved = await runWithDbSecurityContext(
            {
              userId: user.id,
              principalType: 'marketplace',
              bypassRls: false,
              skipRateLimit: true,
            },
            () => activeStorefrontDistributorId(user.id, user.distributorId),
          );
          if (resolved) {
            distributorIds = [resolved];
          }
        }
      }
      if (distributorIds.length === 0) {
        throw new GraphQLError('Sign in with your distributor referral code to view products', {
          extensions: { code: 'UNAUTHENTICATED' },
        });
      }
      // Explicit GUC bind for production laku_app (ALS from the route wrapper is not enough).
      return runWithDbSecurityContext(
        {
          userId: user.id,
          principalType: 'marketplace',
          bypassRls: false,
          skipRateLimit: true,
          storefrontDistributorId: distributorIds[0],
        },
        () =>
          fetchMarketplaceProducts({
            ...args,
            marketplaceUserId: user.id,
            distributorIds,
          }),
      );
    },
    mobileCart: async (_: unknown, args: { userId: number }, ctx: unknown) => {
      const owner = cartOwner(ctx, args.userId);
      const user = getContextUser(ctx);
      let distributorId = user?.distributorId ?? null;
      if (distributorId == null) {
        const { getDbSecurityContext } = await import('@/lib/db');
        const stashed = getDbSecurityContext()?.storefrontDistributorId;
        if (typeof stashed === 'number' && stashed > 0) distributorId = stashed;
      }
      return fetchMobileCart(
        owner,
        distributorId,
        owner.salesLoginId ? await salesCartSegment(ctx) : undefined,
      );
    },
    mobileUserActivity: async (
      _: unknown,
      args: { userId: number; type: string },
      ctx: unknown,
    ) => fetchMobileUserActivity({ ...activityOwner(ctx, args.userId), type: args.type }),
    mobileOrders: async (_: unknown, args: { userId: number; page?: number; limit?: number }, ctx: unknown) => {
      requireMarketplaceUser(ctx, args.userId);
      const user = getContextUser(ctx);
      let distributorId = user?.distributorId ?? null;
      if (distributorId == null && user?.type === 'marketplace') {
        const { getDbSecurityContext, runWithDbSecurityContext } = await import('@/lib/db');
        const stashed = getDbSecurityContext()?.storefrontDistributorId;
        if (typeof stashed === 'number' && stashed > 0) {
          distributorId = stashed;
        } else {
          const { activeStorefrontDistributorId } = await import('@/lib/marketplace/access');
          distributorId = await runWithDbSecurityContext(
            {
              userId: user.id,
              principalType: 'marketplace',
              bypassRls: false,
              skipRateLimit: true,
            },
            () => activeStorefrontDistributorId(user.id),
          );
        }
      }
      return fetchMobileOrders({
        ...args,
        distributorId,
      });
    },
    mobileSearchHistory: async (
      _: unknown,
      args: { userId: number; limit?: number },
      ctx: unknown,
    ) => fetchMobileSearchHistory({ ...activityOwner(ctx, args.userId), limit: args.limit }),
  },
  Mutation: {
    updateMarketplaceUser: withMarketplaceAuth(updateMarketplaceUser),
    createMarketplaceAddress: async (_: unknown, args: Parameters<typeof createMarketplaceAddress>[0], ctx: unknown) => {
      requireMarketplaceUser(ctx, args.userId);
      const address = await createMarketplaceAddress(args);
      if (!address) {
        return { success: false, message: 'Failed to create address', address: null };
      }
      return { success: true, message: 'Address created', address };
    },
    updateMarketplaceAddress: async (_: unknown, args: Parameters<typeof updateMarketplaceAddress>[0], ctx: unknown) => {
      requireMarketplaceUser(ctx, args.userId);
      return {
        success: true,
        message: 'Address updated',
        address: await updateMarketplaceAddress(args),
      };
    },
    deleteMarketplaceAddress: async (_: unknown, args: Parameters<typeof deleteMarketplaceAddress>[0], ctx: unknown) => {
      requireMarketplaceUser(ctx, args.userId);
      return {
        success: true,
        message: 'Address deleted',
        address: await deleteMarketplaceAddress(args),
      };
    },
    addToCart: async (_: unknown, args: { input: Parameters<typeof addToCart>[0] }, ctx: unknown) => {
      const user = getContextUser(ctx);
      if (!user) {
        return { success: false, cartItem: null, message: 'Sign in before adding to the PO.' };
      }
      let salesBuyer: Awaited<ReturnType<typeof getAssignedBuyer>> = null;
      if (user.type === 'sales') {
        if (args.input.userId !== user.id) {
          return { success: false, cartItem: null, message: 'This session does not match the salesman account. Sign in again.' };
        }
        if (!user.salesAgentId || !user.distributorId) {
          return { success: false, cartItem: null, message: 'Sign in with your distributor referral code before adding to the PO.' };
        }
        const buyerId = typeof args.input.buyerId === 'string' ? args.input.buyerId.trim() : '';
        if (!buyerId) {
          return { success: false, cartItem: null, message: 'Select a client before adding to the PO.' };
        }
        salesBuyer = await getAssignedBuyer(user.salesAgentId, user.distributorId, buyerId);
        if (!salesBuyer) {
          return { success: false, cartItem: null, message: 'That client is not assigned to you.' };
        }
      } else if (user.type !== 'marketplace') {
        return { success: false, cartItem: null, message: 'Sign in as a buyer or salesman before adding to the PO.' };
      } else if (args.input.userId !== user.id) {
        return { success: false, cartItem: null, message: 'This session does not match the buyer account. Sign in again.' };
      }
      const owner: CartOwner = user.type === 'sales'
        ? { userId: null, salesLoginId: user.id }
        : { userId: user.id, salesLoginId: null };
      const product = await prisma.product.findUnique({
        where: { productId: args.input.productId },
        select: { userId: true, status: true, marketplaceStatus: true, stockLevels: true, name: true },
      });
      const published =
        product?.status === 'Published' &&
        product.marketplaceStatus === 'Published' &&
        product.userId != null &&
        product.userId === user?.distributorId;
      const allowed = owner.salesLoginId
        ? published
        : published && (await isMarketplaceMember(owner.userId ?? 0, product?.userId ?? 0));
      if (!allowed || product?.userId == null) {
        return { success: false, cartItem: null, message: 'This product is not in your distributor storefront' };
      }
      const requestedPackage = String(args.input.packageType || 'Pieces').trim() || 'Pieces';
      const requestedLevel = normalizeStockLevels(product.stockLevels).find(
        (level) => level.name.toLocaleLowerCase() === requestedPackage.toLocaleLowerCase(),
      );
      if (requestedLevel && !isSoldOnMarketplace(requestedLevel)) {
        return {
          success: false,
          cartItem: null,
          message: `${requestedLevel.name} is not sold on the marketplace for this product.`,
        };
      }
      return addToCart({
        ...args.input,
        userId: owner.userId ?? args.input.userId,
        salesLoginId: owner.salesLoginId,
        distributorId: user?.distributorId ?? null,
        buyer: salesBuyer,
        segmentBusinessType: salesBuyer?.businessType ?? null,
      });
    },
    updateCartItem: async (_: unknown, args: { input: Parameters<typeof updateCartItem>[0] }, ctx: unknown) => {
      const user = getContextUser(ctx);
      if (!user || (user.type !== 'marketplace' && user.type !== 'sales')) {
        return { success: false, cartItem: null, message: 'Unauthorized' };
      }

      const existingItem = await prisma.userActivity.findUnique({
        where: { id: args.input.cartItemId },
        select: { userId: true, salesLoginId: true, activityType: true },
      });

      if (!existingItem || existingItem.activityType !== 'cart') {
        return { success: false, cartItem: null, message: 'Cart item not found' };
      }

      const ownsItem = user.type === 'sales'
        ? existingItem.salesLoginId === user.id && existingItem.userId == null
        : existingItem.userId === user.id && existingItem.salesLoginId == null;
      if (!ownsItem) {
        return { success: false, cartItem: null, message: 'You can only change products in your own PO.' };
      }

      return updateCartItem(args.input);
    },
    removeCartItem: async (_: unknown, args: { cartItemId: number }, ctx: unknown) => {
      const user = getContextUser(ctx);
      if (!user || (user.type !== 'marketplace' && user.type !== 'sales')) {
        return { success: false, cartItem: null, message: 'Unauthorized' };
      }

      const existingItem = await prisma.userActivity.findUnique({
        where: { id: args.cartItemId },
        select: { userId: true, salesLoginId: true, activityType: true },
      });

      if (!existingItem || existingItem.activityType !== 'cart') {
        return { success: false, cartItem: null, message: 'Cart item not found' };
      }

      const ownsItem = user.type === 'sales'
        ? existingItem.salesLoginId === user.id && existingItem.userId == null
        : existingItem.userId === user.id && existingItem.salesLoginId == null;
      if (!ownsItem) {
        return { success: false, cartItem: null, message: 'You can only change products in your own PO.' };
      }

      return removeCartItem(args.cartItemId);
    },
    clearCart: async (
      _: unknown,
      args: { userId: number; trackAbandonment?: boolean | null },
      ctx: unknown,
    ) => {
      const owner = cartOwner(ctx, args.userId);
      return clearCart(owner, {
        trackAbandonment: args.trackAbandonment !== false,
      });
    },
    addUserActivity: async (_: unknown, args: { input: Parameters<typeof addUserActivity>[0] }, ctx: unknown) => {
      const owner = activityOwner(ctx, args.input.userId ?? 0);
      return addUserActivity({ ...args.input, ...owner });
    },
    deleteUserActivity: async (
      _: unknown,
      args: { userId: number; productId: string; type: string },
      ctx: unknown,
    ) => deleteUserActivity({ ...activityOwner(ctx, args.userId), productId: args.productId, type: args.type }),
    addSearchHistory: async (
      _: unknown,
      args: { userId: number; query: string },
      ctx: unknown,
    ) => addSearchHistory({ ...activityOwner(ctx, args.userId), query: args.query }),
    removeSearchHistory: async (
      _: unknown,
      args: { userId: number; query: string },
      ctx: unknown,
    ) => removeSearchHistory({ ...activityOwner(ctx, args.userId), query: args.query }),
    clearSearchHistory: async (_: unknown, args: { userId: number }, ctx: unknown) =>
      clearSearchHistory(activityOwner(ctx, args.userId)),
  },
};
