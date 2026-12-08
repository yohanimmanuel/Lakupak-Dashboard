import { normalizeStorefrontSlug } from '@/lib/marketplace/storefrontSlugPure';

/** Public buyer marketplace origin (no trailing slash). */
export function getMarketplaceBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_MARKETPLACE_URL ||
    process.env.MARKETPLACE_PUBLIC_URL ||
    'https://shop.lakupak.com'
  ).replace(/\/$/, '');
}

/**
 * Absolute storefront home URL for a distributor.
 * Shape: https://shop.lakupak.com/{company-slug}
 */
export function buildDistributorStorefrontUrl(input: {
  slug?: string | null;
  companyName?: string | null;
}): string {
  const slug =
    (input.slug && normalizeStorefrontSlug(input.slug)) ||
    (input.companyName ? normalizeStorefrontSlug(input.companyName) : '');
  if (!slug) return getMarketplaceBaseUrl();
  return `${getMarketplaceBaseUrl()}/${slug}`;
}
