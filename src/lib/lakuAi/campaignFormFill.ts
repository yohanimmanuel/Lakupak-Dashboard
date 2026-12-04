/** Client-safe marketplace campaign (homepage banner) fill helpers. */

export type CampaignFormFill = {
  existingCampaignId: number | null;
  title: string;
  subtitle: string;
  discountText: string;
  endDateText: string;
  detailsBody: string;
  isPublished: boolean;
};

const CAMPAIGNS_MARK = '<!--laku-campaigns:';
const CAMPAIGNS_STRIP = /\n*<!--laku-campaigns:[\s\S]*?-->\s*/g;

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function sanitizeCampaignFill(value: Partial<CampaignFormFill> | null | undefined): CampaignFormFill | null {
  if (!value) return null;
  const title = clip(value.title, 80);
  if (!title) return null;
  const id = Number(value.existingCampaignId);
  return {
    existingCampaignId: Number.isFinite(id) && id > 0 ? id : null,
    title,
    subtitle: clip(value.subtitle, 120),
    discountText: clip(value.discountText, 40),
    endDateText: clip(value.endDateText, 80),
    detailsBody: clip(value.detailsBody, 2000),
    isPublished: value.isPublished === true,
  };
}

export function embedCampaignFillsInReply(text: string, fills: CampaignFormFill[]): string {
  const visible = text.replace(CAMPAIGNS_STRIP, '').trim();
  const clean = fills.map((row) => sanitizeCampaignFill(row)).filter((row): row is CampaignFormFill => Boolean(row)).slice(0, 4);
  if (!clean.length) return visible;
  return `${visible}\n\n${CAMPAIGNS_MARK}${JSON.stringify(clean)}-->`;
}

export function extractCampaignFillsFromReply(text: string): {
  text: string;
  campaignFills: CampaignFormFill[];
} {
  const match = text.match(/<!--laku-campaigns:([\s\S]*?)-->/);
  const visible = text.replace(CAMPAIGNS_STRIP, '').trim();
  if (!match) return { text: visible, campaignFills: [] };
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    if (!Array.isArray(parsed)) return { text: visible, campaignFills: [] };
    const campaignFills = parsed
      .map((row) => sanitizeCampaignFill(row as Partial<CampaignFormFill>))
      .filter((row): row is CampaignFormFill => Boolean(row))
      .slice(0, 4);
    return { text: visible, campaignFills };
  } catch {
    return { text: visible, campaignFills: [] };
  }
}
