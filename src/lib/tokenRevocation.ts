import { prisma } from '@/lib/db';

/** Bump dashboard user tokenVersion so previously issued access JWTs fail auth resolution. */
export async function bumpDashboardTokenVersion(userId: number): Promise<number> {
  if (!Number.isInteger(userId) || userId <= 0) return 0;
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
    select: { tokenVersion: true },
  });
  return updated.tokenVersion;
}

/** Bump marketplace user tokenVersion so previously issued access JWTs fail auth resolution. */
export async function bumpMarketplaceTokenVersion(userId: number): Promise<number> {
  if (!Number.isInteger(userId) || userId <= 0) return 0;
  const updated = await prisma.marketplaceUser.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
    select: { tokenVersion: true },
  });
  return updated.tokenVersion;
}
