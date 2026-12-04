import { prisma } from '@/lib/db';
import type { SalesAgentFormFill, SalesAgentProductPick } from '@/lib/lakuAi/salesFormFill';

type CatalogProduct = { id: number; productId: string; name: string; brand: string };
type CatalogBuyer = { buyerId: string; storeName: string; owner: string };

function fold(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function editDistance(left: string, right: string): number {
  const rows = Array.from({ length: left.length + 1 }, (_, index) => [index]);
  for (let column = 1; column <= right.length; column += 1) rows[0][column] = column;
  for (let i = 1; i <= left.length; i += 1) {
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
    }
  }
  return rows[left.length][right.length];
}

function squeeze(value: string): string {
  return value.replace(/(.)\1+/g, '$1');
}

function wordsClose(left: string, right: string): boolean {
  if (!left || !right) return false;
  if (left === right || left.includes(right) || right.includes(left)) return true;
  if (squeeze(left) === squeeze(right) || squeeze(left).includes(squeeze(right)) || squeeze(right).includes(squeeze(left))) {
    return true;
  }
  const leftWords = left.split(' ').filter((word) => word.length >= 4);
  const rightWords = right.split(' ').filter((word) => word.length >= 4);
  return leftWords.some((word) =>
    rightWords.some(
      (other) =>
        squeeze(word) === squeeze(other) ||
        (Math.abs(word.length - other.length) <= 2 && editDistance(word, other) <= 2),
    ),
  );
}

function bestBuyers(query: string, buyers: CatalogBuyer[]): CatalogBuyer[] {
  const folded = fold(query);
  if (folded.length < 3) return [];
  const ranked = buyers
    .map((buyer) => {
      const owner = fold(buyer.owner);
      const store = fold(buyer.storeName);
      const exact = owner === folded || store === folded;
      const contains = owner.includes(folded) || store.includes(folded) || folded.includes(owner) || folded.includes(store);
      const close = wordsClose(folded, owner) || wordsClose(folded, store);
      const score = exact ? 3 : contains ? 2 : close ? 1 : 0;
      return { buyer, score };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!ranked.length) return [];
  const best = ranked[0].score;
  return ranked.filter((row) => row.score === best).slice(0, 8).map((row) => row.buyer);
}

function productMatches(query: string, product: CatalogProduct): boolean {
  const folded = fold(query);
  if (folded.length < 3) return false;
  return wordsClose(folded, fold(product.name)) || wordsClose(folded, fold(product.brand));
}

function toPick(product: CatalogProduct): SalesAgentProductPick {
  return {
    productId: product.productId,
    productDbId: product.id,
    name: product.name,
    variantScope: 'entire',
    variantOptionIds: [],
  };
}

export function matchSalesAgentCatalog(
  fill: SalesAgentFormFill,
  products: CatalogProduct[],
  buyers: CatalogBuyer[],
): SalesAgentFormFill {
  const clients = fill.clientNames.flatMap((name) => bestBuyers(name, buyers));
  const seenBuyers = new Set<string>();
  const uniqueClients = clients.filter((buyer) => {
    if (seenBuyers.has(buyer.buyerId)) return false;
    seenBuyers.add(buyer.buyerId);
    return true;
  });
  const unmatchedClients = fill.clientNames.filter((name) => bestBuyers(name, buyers).length === 0);

  let picked: CatalogProduct[] = [];
  let unmatchedProducts: string[] = [];
  if (fill.productMode === 'all') {
    const excluded = products.filter((product) =>
      fill.excludedProductNames.some((name) => productMatches(name, product)),
    );
    picked = products.filter((product) => !excluded.includes(product));
    unmatchedProducts = fill.excludedProductNames.filter(
      (name) => !products.some((product) => productMatches(name, product)),
    );
  } else if (fill.productMode === 'named') {
    picked = products.filter((product) => fill.productNames.some((name) => productMatches(name, product)));
    unmatchedProducts = fill.productNames.filter((name) => !products.some((product) => productMatches(name, product)));
  }

  const seenProducts = new Set<string>();
  return {
    ...fill,
    clients: uniqueClients.map((buyer) => ({
      buyerId: buyer.buyerId,
      storeName: buyer.storeName,
      owner: buyer.owner,
    })),
    products: picked
      .filter((product) => {
        if (seenProducts.has(product.productId)) return false;
        seenProducts.add(product.productId);
        return true;
      })
      .map(toPick),
    unmatchedClients,
    unmatchedProducts,
  };
}

export async function attachSalesAgentCatalog(
  userId: number,
  fill: SalesAgentFormFill,
): Promise<SalesAgentFormFill> {
  const needsCatalog =
    fill.clientNames.length > 0 || fill.productMode === 'all' || fill.productMode === 'named';
  if (!needsCatalog) return fill;
  try {
    const [products, buyers] = await Promise.all([
      prisma.product.findMany({
        where: { userId, status: 'Published' },
        select: { id: true, productId: true, name: true, brand: true },
        orderBy: { name: 'asc' },
        take: 1000,
      }),
      prisma.buyer.findMany({
        where: { userId },
        select: { buyerId: true, storeName: true, owner: true },
        orderBy: { storeName: 'asc' },
        take: 1000,
      }),
    ]);
    return matchSalesAgentCatalog(fill, products, buyers);
  } catch (error) {
    console.error('[lakuAi] sales agent catalog lookup failed', error);
    return fill;
  }
}
