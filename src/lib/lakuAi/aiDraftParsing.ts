import type { SupplierAiFill } from '@/lib/lakuAi/pendingSupplierFill';
import type { CampaignAiFill } from '@/lib/lakuAi/pendingCampaignFill';

function objectInReply(raw: string, key: string): Record<string, unknown> | null {
  for (let index = raw.indexOf('{'); index >= 0; index = raw.indexOf('{', index + 1)) {
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let end = index; end < raw.length; end++) {
      const ch = raw[end];
      if (quoted) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') quoted = false;
      } else if (ch === '"') quoted = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try {
          const obj: unknown = JSON.parse(raw.slice(index, end + 1));
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            const candidate = (obj as Record<string, unknown>)[key];
            if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) return candidate as Record<string, unknown>;
          }
        } catch { /* keep scanning */ }
        break;
      }
    }
  }
  return null;
}
function field(row: Record<string, unknown>, key: string, max = 500): string {
  return typeof row[key] === 'string' ? row[key].trim().slice(0, max) : '';
}
export function parseSupplierDraft(raw: string): SupplierAiFill | null {
  const row = objectInReply(raw, 'createSupplier');
  if (!row || !field(row, 'supplierName')) return null;
  return {
    supplierName: field(row, 'supplierName', 120),
    contact: field(row, 'contact'),
    phone: field(row, 'phone', 32),
    email: field(row, 'email', 254),
    businessType: field(row, 'businessType'),
    address: field(row, 'address'),
    notes: field(row, 'notes'),
  };
}
export function parseCampaignDraft(raw: string): CampaignAiFill | null {
  const row = objectInReply(raw, 'createCampaign');
  if (!row || !field(row, 'title')) return null;
  return {
    title: field(row, 'title', 200),
    subtitle: field(row, 'subtitle'),
    discountText: field(row, 'discountText'),
    endDateText: field(row, 'endDateText'),
    detailsBody: field(row, 'detailsBody', 2000),
  };
}
export function stripAiDraftJson(raw: string): string {
  return raw.replace(/\{[\s\S]*"(?:createSupplier|createCampaign)"[\s\S]*\}\s*$/, '').trim();
}
