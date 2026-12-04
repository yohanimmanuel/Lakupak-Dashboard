/**
 * Shared Create / Read / Update rules for Lakupak AI form fills.
 * Deletion is never allowed. Nothing is saved until the user clicks Save.
 */

export type CrudLocale = 'en' | 'id';

/** True when the user asks the AI to delete or remove catalog/CRM records. */
export function messageRequestsRecordDelete(message: string): boolean {
  const text = String(message ?? '').trim();
  if (!text) return false;
  const destructiveVerb = /\b(delete|remove|hapus|hilangkan|buang|scratch|wipe|destroy|erase|purge|singkirkan)\b/i;
  if (!destructiveVerb.test(text)) return false;
  // Clearing a value is an update; do not confuse it with deleting a record.
  if (/\b(remove|hapus|hilangkan)\s+(?:the\s+|nilai\s+)?(?:discount|diskon|price|harga|subchannel|sub-channel|field|kolom)\s+(?:from|dari|on|di)\b/i.test(text)) return false;
  return /\b(buyer|buyers|pembeli|client|klien|product|produk|offer|penawaran|discount|diskon|promo|rate|sales\s*agent|agen\s+penjualan|salesman|sales\s*team|tim\s+penjualan|tim\s+sales|prospect|prospek|order|pesanan|supplier|pemasok|campaign|kampanye|automation|otomasi|workflow|stock|stok|inventory|persediaan|logistics|logistik)\b/i.test(text);
}

export function deleteRefusalReply(locale: CrudLocale): string {
  return locale === 'id'
    ? 'Saya tidak boleh menghapus data. Saya hanya bisa membuat, membaca, atau mengisi formulir untuk memperbarui. Hapus manual di dasbor jika diperlukan.'
    : 'I am not allowed to delete data. I can only create, read, or fill forms to update. Delete manually in the dashboard if you need to.';
}

/**
 * System-prompt block shared by every C/R/U form surface.
 * Keep this the single source of truth for create vs edit vs read vs delete.
 */
export function sharedCrudFormRules(): string {
  return [
    'RECORD ACTIONS (Create, Read, Update only — never Delete):',
    'Create: when they ask to add a buyer, product, offer, sales agent, or sales team, prepare Fill form fields only. Do not save. Do not invent an id. Confirm the proposed fields in plain language, then tell them to use Fill form fields and Save.',
    'Read: answer from the account context. Do not invent buyers, products, offers, agents, prices, or stock.',
    'Update: when they ask to change an existing record, find that record and prepare Fill form fields with only the fields they want changed plus the identity needed to open it. Do not create a second copy. Do not say it was already saved.',
    'Delete: never delete, remove, soft-delete, or clear a buyer, product, offer, sales agent, sales team, prospect, or order. If they ask to delete, refuse and tell them to delete manually in the dashboard.',
    'Follow-ups in the same create or update stay on that form fill. Emit the fill again when they add or change a field (segment, subchannel, price, stock, client, product, target, and so on). Do not answer with only a written summary when a Fill form fields button is still needed.',
    'Market segment, main channel, and subchannel on a buyer are buyer form fields. They are never a workflow or automation request.',
    'Workflow unavailable copy is only for automation canvas steps that are not in the catalog. Never use it for buyers, products, offers, or sales form work.',
    'After any create or update fill, nothing is saved until they click Save on the form.',
  ].join('\n');
}
