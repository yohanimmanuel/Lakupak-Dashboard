/** Client-only transport for AI campaign drafts. No business mutation. */
export type CampaignAiFill = {
  title: string;
  subtitle?: string;
  discountText?: string;
  endDateText?: string;
  detailsBody?: string;
};
const KEY = 'laku-ai-campaign-fill';
export function writePendingCampaignFill(fill: CampaignAiFill): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(KEY, JSON.stringify(fill));
}
export function takePendingCampaignFill(): CampaignAiFill | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(KEY);
  window.sessionStorage.removeItem(KEY);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (typeof record.title !== 'string' || !record.title.trim()) return null;
    const fill: CampaignAiFill = { title: record.title.slice(0, 200) };
    for (const key of ['subtitle', 'discountText', 'endDateText', 'detailsBody'] as const) {
      if (typeof record[key] === 'string') fill[key] = record[key].slice(0, 2000);
    }
    return fill;
  } catch {
    return null;
  }
}
