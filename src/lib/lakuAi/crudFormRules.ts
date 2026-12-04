/**
 * Shared Create / Read / Update rules for Lakupak AI form fills.
 * Deletion is never allowed. Nothing is saved until the user clicks Save.
 */

export type CrudLocale = 'en' | 'id';

/** True when the user asks the AI to delete or remove catalog/CRM records. */
export function messageRequestsRecordDelete(message: string): boolean {
  const text = String(message ?? '').trim();
  if (!text) return false;
  const destroy = /\b(delete|remove|hapus|hilangkan|buang|scratch|wipe)\b/i.test(text);
  if (!destroy) return false;
  return /\b(buyer|buyers|pembeli|client|klien|supplier|pemasok|vendor|product|produk|offer|penawaran|campaign|kampanye|discount|diskon|promo|rate|sales\s*agent|agen\s+penjualan|salesman|sales\s*team|tim\s+penjualan|tim\s+sales|prospect|prospek|order|pesanan)\b/i.test(
    text,
  );
}

export function deleteRefusalReply(locale: CrudLocale): string {
  return locale === 'id'
    ? 'Saya tidak boleh menghapus data. Hapus manual di dasbor jika diperlukan. Saya bisa membantu analisis performa, omzet, produk, atau pembeli dari data akun Anda.'
    : 'I am not allowed to delete data. Delete manually in the dashboard if you need to. I can help analyse performance, revenue, products, or buyers from your account data.';
}

/**
 * System-prompt block shared by every C/R/U form surface.
 * Keep this the single source of truth for create vs edit vs read vs delete.
 */
export function sharedCrudFormRules(): string {
  return [
    'RECORD ACTIONS (Create, Read, Update only — never Delete):',
    'Create: when they ask to add a buyer, supplier, product, offer rate, campaign, order, sales agent, or sales team, prepare Fill form fields only. Do not save. Do not invent an id. Confirm the proposed fields in plain language, then tell them to use Fill form fields and Save.',
    'Read / analysis: answer from the account context. Do not invent buyers, suppliers, products, offers, agents, prices, stock, or revenue.',
    'Update: when they ask to change an existing record, find that record and prepare Fill form fields with only the fields they want changed plus the identity needed to open it. Do not create a second copy. Do not say it was already saved. Prefer Fill form fields for order content edits; do not claim status was already changed in chat.',
    'Delete: never delete, remove, soft-delete, or clear a buyer, supplier, product, offer, campaign, sales agent, sales team, prospect, or order. If they ask to delete, refuse and tell them to delete manually in the dashboard.',
    'Follow-ups in the same create or update stay on that form fill. Always keep a Fill form fields button when a form is ready. Do not answer with only a written summary.',
    'Market segment, main channel, and subchannel on a buyer are buyer form fields. They are never a workflow or automation request.',
    'Offer rates (client discounts) and campaigns (homepage banners) are different forms. Do not mix them.',
    'Workflow unavailable copy is only for automation canvas steps that are not in the catalog. Never use it for buyers, suppliers, products, offers, campaigns, orders, or sales form work.',
    'After any create or update fill, nothing is saved until they click Save on the form.',
  ].join('\n');
}
