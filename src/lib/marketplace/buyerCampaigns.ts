import { prisma } from '@/lib/db';

/** Published Kampanye banner, the card the marketplace special-offers section renders. */
export type BuyerCampaignCard = {
  id: string;
  title: string;
  subtitle: string;
  discountText: string;
  endDateText: string;
  backgroundColor: string;
  textColor: string;
  detailsBody: string;
  bannerImageUrl: string | null;
  customBannerImageUrl: string | null;
  rightIconKey: string;
  discountIconKey: string;
  publishedAt: string | null;
};

const campaignSelect = {
  id: true,
  title: true,
  subtitle: true,
  discountText: true,
  endDateText: true,
  backgroundColor: true,
  textColor: true,
  detailsBody: true,
  bannerImageUrl: true,
  customBannerImageUrl: true,
  rightIconKey: true,
  discountIconKey: true,
  publishedAt: true,
} as const;

type CampaignRow = {
  id: number;
  title: string;
  subtitle: string;
  discountText: string;
  endDateText: string;
  backgroundColor: string;
  textColor: string;
  detailsBody: string;
  bannerImageUrl: string | null;
  customBannerImageUrl: string | null;
  rightIconKey: string;
  discountIconKey: string;
  publishedAt: Date | null;
};

function toCard(row: CampaignRow): BuyerCampaignCard {
  return {
    id: String(row.id),
    title: row.title,
    subtitle: row.subtitle,
    discountText: row.discountText,
    endDateText: row.endDateText,
    backgroundColor: row.backgroundColor,
    textColor: row.textColor,
    detailsBody: row.detailsBody,
    bannerImageUrl: row.bannerImageUrl,
    customBannerImageUrl: row.customBannerImageUrl,
    rightIconKey: row.rightIconKey || 'gift',
    discountIconKey: row.discountIconKey || 'flash',
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
  };
}

/** Published campaigns for a buyer account's store. Sales accounts never reach this. */
export async function listBuyerCampaigns(
  distributorId: number,
  buyerId: string,
): Promise<BuyerCampaignCard[]> {
  if (!buyerId || !Number.isInteger(distributorId) || distributorId <= 0) return [];

  const rows = await prisma.marketplaceHomeOffer.findMany({
    where: {
      userId: distributorId,
      isPublished: true,
    },
    orderBy: [{ sortOrder: 'asc' }, { publishedAt: 'desc' }, { createdAt: 'desc' }],
    select: campaignSelect,
  });
  return rows.map(toCard);
}

export async function getBuyerCampaign(
  distributorId: number,
  buyerId: string,
  id: string,
): Promise<BuyerCampaignCard | null> {
  const offerId = Number(id);
  if (!Number.isInteger(offerId) || offerId <= 0) return null;
  if (!buyerId || !Number.isInteger(distributorId) || distributorId <= 0) return null;

  const row = await prisma.marketplaceHomeOffer.findFirst({
    where: {
      id: offerId,
      userId: distributorId,
      isPublished: true,
    },
    select: campaignSelect,
  });
  return row ? toCard(row) : null;
}
