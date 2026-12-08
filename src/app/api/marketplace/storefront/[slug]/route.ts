import { NextRequest, NextResponse } from 'next/server';
import { prisma, runWithSystemBypassDb } from '@/lib/db';
import {
  ensureUserStorefrontSlug,
  isReservedStorefrontSlug,
  normalizeStorefrontSlug,
} from '@/lib/marketplace/storefrontSlug';
import { getSecurityHeaders } from '@/utils/auth-security';

type Params = { params: Promise<{ slug: string }> };

/**
 * Public resolve: company-name slug → distributor storefront metadata.
 * Used by Marketplace-Web for /{slug} home routing and login prefill.
 */
export async function GET(_req: NextRequest, { params }: Params) {
  const headers = getSecurityHeaders();
  const { slug: raw } = await params;
  const slug = normalizeStorefrontSlug(decodeURIComponent(raw || ''));

  if (!slug || isReservedStorefrontSlug(slug)) {
    return NextResponse.json({ error: 'Storefront not found' }, { status: 404, headers });
  }

  try {
    return await runWithSystemBypassDb(async () => {
      let user = await prisma.user.findFirst({
        where: {
          storefrontSlug: slug,
          isSuspended: false,
          accountStatus: 'active',
        },
        select: {
          id: true,
          storefrontSlug: true,
          marketplaceReferralCode: true,
          company: { select: { name: true, logo: true } },
          name: true,
        },
      });

      // Lazy backfill: match by company name slug if column not yet set.
      if (!user) {
        const candidates = await prisma.user.findMany({
          where: {
            isSuspended: false,
            accountStatus: 'active',
            storefrontSlug: null,
            company: { isNot: null },
          },
          select: {
            id: true,
            marketplaceReferralCode: true,
            company: { select: { name: true, logo: true } },
            name: true,
          },
          take: 500,
        });
        const match = candidates.find(
          (row) => normalizeStorefrontSlug(row.company?.name || '') === slug,
        );
        if (match?.company?.name) {
          const ensured = await ensureUserStorefrontSlug(match.id);
          if (ensured === slug) {
            user = {
              id: match.id,
              storefrontSlug: ensured,
              marketplaceReferralCode: match.marketplaceReferralCode,
              company: match.company,
              name: match.name,
            };
          }
        }
      }

      if (!user?.storefrontSlug) {
        return NextResponse.json({ error: 'Storefront not found' }, { status: 404, headers });
      }

      const companyName =
        user.company?.name?.trim() || user.name?.trim() || 'Storefront';

      return NextResponse.json(
        {
          distributorId: user.id,
          slug: user.storefrontSlug,
          companyName,
          logo: user.company?.logo ?? null,
          referralCode: user.marketplaceReferralCode ?? null,
        },
        {
          status: 200,
          headers: {
            ...headers,
            'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
          },
        },
      );
    });
  } catch (error) {
    console.error('[marketplace/storefront/slug]', error);
    return NextResponse.json({ error: 'Failed to resolve storefront' }, { status: 500, headers });
  }
}
