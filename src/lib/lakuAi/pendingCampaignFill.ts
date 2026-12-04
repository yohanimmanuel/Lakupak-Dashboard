import { sanitizeCampaignFill, type CampaignFormFill } from '@/lib/lakuAi/campaignFormFill';

const STORAGE_KEY = 'laku-ai-campaign-fill';
export const PENDING_CAMPAIGN_FILL_EVENT = 'laku-ai-campaign-fill';

export function writePendingCampaignFill(fill: CampaignFormFill): void {
  if (typeof window === 'undefined') return;
  const clean = sanitizeCampaignFill(fill);
  if (!clean) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Navigation still opens the form.
  }
  window.dispatchEvent(new Event(PENDING_CAMPAIGN_FILL_EVENT));
}

export function readPendingCampaignFill(): CampaignFormFill | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return sanitizeCampaignFill(JSON.parse(raw) as Partial<CampaignFormFill>);
  } catch {
    return null;
  }
}

export function takePendingCampaignFill(): CampaignFormFill | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    return sanitizeCampaignFill(JSON.parse(raw) as Partial<CampaignFormFill>);
  } catch {
    return null;
  }
}
