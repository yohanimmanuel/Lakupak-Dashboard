import { generateSlug } from '@/utils/slugUtils';

const RESERVED = new Set([
  'login',
  'register',
  'access-pending',
  'search',
  'product',
  'cart',
  'checkout',
  'offers',
  'promo',
  'seller',
  'distributor',
  'account',
  'orders',
  'sales',
  'messages',
  'notifications',
  'settings',
  'help',
  'policies',
  'community-rules',
  'app',
  'forgot-password',
  'reset-password',
  'api',
  'store',
  'admin',
  'www',
]);

/** Client-safe slug helpers — no DB / Node imports. */
export function normalizeStorefrontSlug(raw: string): string {
  return generateSlug(raw);
}

export function isReservedStorefrontSlug(slug: string): boolean {
  return RESERVED.has(slug.toLowerCase());
}
