import { prisma } from '@/lib/db';
import {
  isReservedStorefrontSlug,
  normalizeStorefrontSlug,
} from '@/lib/marketplace/storefrontSlugPure';

export {
  isReservedStorefrontSlug,
  normalizeStorefrontSlug,
} from '@/lib/marketplace/storefrontSlugPure';

/** Allocate a unique storefrontSlug for this distributor from a company/display name. */
export async function syncUserStorefrontSlug(
  userId: number,
  companyName: string,
): Promise<string | null> {
  const base = normalizeStorefrontSlug(companyName);
  if (!base || isReservedStorefrontSlug(base)) return null;

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { storefrontSlug: true },
  });

  // Keep current slug if it still matches the base (or base-N owned by this user).
  if (
    existing?.storefrontSlug &&
    (existing.storefrontSlug === base ||
      existing.storefrontSlug.startsWith(`${base}-`))
  ) {
    const stillFree = await prisma.user.findFirst({
      where: {
        storefrontSlug: existing.storefrontSlug,
        NOT: { id: userId },
      },
      select: { id: true },
    });
    if (!stillFree) return existing.storefrontSlug;
  }

  let candidate = base;
  let n = 1;
  for (;;) {
    if (!isReservedStorefrontSlug(candidate)) {
      const taken = await prisma.user.findFirst({
        where: {
          storefrontSlug: candidate,
          NOT: { id: userId },
        },
        select: { id: true },
      });
      if (!taken) {
        await prisma.user.update({
          where: { id: userId },
          data: { storefrontSlug: candidate },
        });
        return candidate;
      }
    }
    n += 1;
    candidate = `${base}-${n}`;
    if (n > 500) return null;
  }
}

/** Ensure the distributor has a slug (lazy backfill from company name). */
export async function ensureUserStorefrontSlug(userId: number): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      storefrontSlug: true,
      company: { select: { name: true } },
      name: true,
    },
  });
  if (!user) return null;
  if (user.storefrontSlug) return user.storefrontSlug;
  const source = user.company?.name?.trim() || user.name?.trim() || '';
  if (!source) return null;
  return syncUserStorefrontSlug(userId, source);
}
