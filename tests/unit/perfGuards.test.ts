import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  prisma: {},
}));
vi.mock('@/lib/meili', () => ({
  getMeiliClient: () => null,
  MEILI_PRODUCTS_INDEX: 'products',
}));
vi.mock('@/app/api/graphql/modules/common/prisma', () => ({
  prisma: {},
}));
vi.mock('@/server/websocket', () => ({
  wsServer: { getWss: () => null },
  WS_SERVER_GLOBAL_KEY: '__lakuWsServer',
}));
vi.mock('@/lib/wsInternalAuth', () => ({
  WS_INTERNAL_SECRET_HEADER: 'x-ws-secret',
  getWsInternalSecret: () => 'secret',
}));

import { createInFlightCoalescer, createSubmitGuard } from '@/lib/inflight';
import { isTabHidden } from '@/lib/tabVisibility';
import { resolveOfferFromLoadedOffers } from '@/lib/offers/getOfferForClientAndProduct';
import { shouldSkipUnreachableWsBroadcast } from '@/utils/websocketBroadcast';
import { withMeiliRetry } from '@/lib/meiliMarketplaceSync';

describe('performance guards', () => {
  it('treats a hidden tab as a pause signal', () => {
    expect(isTabHidden('hidden')).toBe(true);
    expect(isTabHidden('visible')).toBe(false);
  });

  it('coalesces overlapping fetches into one in-flight call', async () => {
    const coalesce = createInFlightCoalescer<number>();
    let runs = 0;
    const run = () =>
      coalesce(async () => {
        runs += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return runs;
      });

    const [first, second] = await Promise.all([run(), run()]);
    expect(runs).toBe(1);
    expect(first).toBe(1);
    expect(second).toBe(1);
  });

  it('ignores a second submit while the first is running', () => {
    const guard = createSubmitGuard();
    expect(guard.tryEnter()).toBe(true);
    expect(guard.tryEnter()).toBe(false);
    guard.leave();
    expect(guard.tryEnter()).toBe(true);
  });
});

describe('batched offer resolution', () => {
  const base = {
    id: 'row-1',
    offerId: 'OFF-1',
    buyerId: 'LKB-1',
    productId: 'LKP-1',
    categoryId: null as string | null,
    variantOptionId: null as number | null,
    eligibleStockLevels: null as string[] | null,
    discountType: 'percentage',
    discountValue: 10,
    buyQuantity: null as number | null,
    freeQuantity: null as number | null,
    promotionApplyMode: 'from_zero',
    startDate: new Date('2026-01-01'),
    endDate: null as Date | null,
    status: 'active',
    name: 'Offer',
    notes: null as string | null,
    description: null as string | null,
    updatedAt: new Date('2026-06-01'),
  };

  it('keeps variant, product, then category priority', () => {
    const offers = [
      { ...base, id: 'cat', offerId: 'OFF-CAT', productId: null, categoryId: 'snacks', updatedAt: new Date('2026-06-03') },
      { ...base, id: 'prod', offerId: 'OFF-PROD', productId: 'LKP-1', variantOptionId: null, updatedAt: new Date('2026-06-02') },
      { ...base, id: 'var', offerId: 'OFF-VAR', productId: 'LKP-1', variantOptionId: 9, updatedAt: new Date('2026-06-01') },
    ];

    expect(
      resolveOfferFromLoadedOffers(offers, { productId: 'LKP-1', merchandisingCategorySlug: 'snacks' }, {
        variantOptionId: 9,
        stockLevelName: 'Pieces',
      })?.offerId,
    ).toBe('OFF-VAR');

    expect(
      resolveOfferFromLoadedOffers(offers, { productId: 'LKP-1', merchandisingCategorySlug: 'snacks' }, {
        variantOptionId: 8,
        stockLevelName: 'Pieces',
      })?.offerId,
    ).toBe('OFF-PROD');
  });

  it('skips stock-restricted offers when the line stock level does not match', () => {
    const offers = [
      {
        ...base,
        eligibleStockLevels: ['Cartons'],
      },
    ];
    expect(
      resolveOfferFromLoadedOffers(offers, { productId: 'LKP-1', merchandisingCategorySlug: 'snacks' }, {
        stockLevelName: 'Pieces',
      }),
    ).toBeNull();
  });
});

describe('Vercel websocket skip', () => {
  const originalVercel = process.env.VERCEL;
  const originalHost = process.env.WS_HOST;

  afterEach(() => {
    if (originalVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalVercel;
    if (originalHost === undefined) delete process.env.WS_HOST;
    else process.env.WS_HOST = originalHost;
  });

  it('skips localhost broadcast on Vercel when no WS server is attached', () => {
    process.env.VERCEL = '1';
    delete process.env.WS_HOST;
    expect(shouldSkipUnreachableWsBroadcast(false)).toBe(true);
    expect(shouldSkipUnreachableWsBroadcast(true)).toBe(false);
  });

  it('keeps local HTTP broadcast off Vercel', () => {
    delete process.env.VERCEL;
    expect(shouldSkipUnreachableWsBroadcast(false)).toBe(false);
  });
});

describe('Meili retry', () => {
  it('retries a failed write and succeeds on a later attempt', async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const run = withMeiliRetry('upsert', async () => {
      attempts += 1;
      if (attempts < 3) throw new Error('temporary');
    });
    const assertion = expect(run).resolves.toBeUndefined();
    await vi.runAllTimersAsync();
    await assertion;
    expect(attempts).toBe(3);
    vi.useRealTimers();
  });
});
