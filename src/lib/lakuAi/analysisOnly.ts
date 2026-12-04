/**
 * Lakupak AI product mode — Create, Read/analysis, and Update (Fill form).
 * Delete stays banned. Nothing is saved until the user clicks Save.
 */
export const LAKU_AI_CREATE_ENABLED = true;
export const LAKU_AI_UPDATE_ENABLED = true;

/** @deprecated Use LAKU_AI_CREATE_ENABLED / LAKU_AI_UPDATE_ENABLED. */
export const LAKU_AI_ANALYSIS_ONLY = !LAKU_AI_CREATE_ENABLED && !LAKU_AI_UPDATE_ENABLED;

export type AnalysisOnlyLocale = 'en' | 'id';

const CREATE_VERB =
  /\b(buat(?:kan)?|bikin|tambah(?:kan)?|create|add|new|baru)\b/i;
const EDIT_VERB =
  /\b(edit(?:kan)?|ubah(?:kan)?|update|perbarui|perbaharui|sunting|change|ganti|set)\b/i;

const UPDATE_ONLY_KINDS = new Set(['buyer_edit', 'supplier_edit', 'order_edit']);

const MIXED_CREATE_EDIT_KINDS = new Set([
  'product_fill',
  'offer_rate_fill',
  'campaign_fill',
  'sales_agent',
]);

function historyContinuesCreateForm(history: Array<{ role: string; content: string }>): boolean {
  return history.some(
    (row) =>
      row.role === 'assistant' &&
      /Fill form fields|Isi kolom formulir|<!--laku-(?:prospects|products|offers|campaigns|suppliers|orders|sales-agents|sales-teams):|Formulir agen penjualan|sales agent form for|formulir pemasok|campaign form|formulir kampanye/i.test(
        row.content,
      ) &&
      !/existing buyer|sudah ada\.|is the existing buyer|already in the catalog|sudah ada di katalog|could not find that buyer|tidak menemukan/i.test(
        row.content,
      ),
  );
}

/** Pure update intents, or mixed intents that look like edit-only (not create). */
export function shouldRefuseUpdate(
  kind: string,
  message: string,
  history: Array<{ role: string; content: string }> = [],
): boolean {
  if (LAKU_AI_UPDATE_ENABLED) return false;
  if (UPDATE_ONLY_KINDS.has(kind)) return true;
  if (!MIXED_CREATE_EDIT_KINDS.has(kind)) return false;

  const creating = CREATE_VERB.test(message);
  const editing = EDIT_VERB.test(message);
  if (creating) return false;
  if (editing) {
    // Allow short follow-ups on an in-progress create form.
    if (historyContinuesCreateForm(history)) return false;
    return true;
  }
  // No create/edit verb: allow if continuing a create fill; otherwise treat product/offer/campaign history edits as update.
  if (historyContinuesCreateForm(history)) return false;
  if (
    history.some(
      (row) =>
        row.role === 'assistant' &&
        /already in the catalog|sudah ada di katalog|existing buyer|sudah ada\.|is the existing buyer/i.test(
          row.content,
        ),
    )
  ) {
    return true;
  }
  return false;
}

export function updateDisabledReply(locale: AnalysisOnlyLocale): string {
  return locale === 'id'
    ? [
        'Mengedit data lewat chat masih dinonaktifkan.',
        'Anda bisa membuat pembeli, produk, penawaran, pesanan, dan formulir baru lewat chat, lalu Isi kolom formulir dan Simpan.',
        'Untuk mengubah data yang sudah ada, edit langsung di dasbor — atau tanya saya untuk analisis.',
      ].join(' ')
    : [
        'Editing existing records from chat is still turned off.',
        'You can create new buyers, products, offers, orders, and other forms from chat, then use Fill form fields and Save.',
        'To change an existing record, edit it in the dashboard — or ask me for analysis.',
      ].join(' ');
}

/** @deprecated Prefer updateDisabledReply when only update is blocked. */
export function createUpdateDisabledReply(locale: AnalysisOnlyLocale): string {
  return updateDisabledReply(locale);
}

export function isCreateUpdateIntentKind(kind: string): boolean {
  return (
    UPDATE_ONLY_KINDS.has(kind) ||
    MIXED_CREATE_EDIT_KINDS.has(kind) ||
    kind === 'buyer_create' ||
    kind === 'supplier_create' ||
    kind === 'order_create' ||
    kind === 'sales_team' ||
    kind === 'places'
  );
}

/** System rules when Create is on but Update is still blocked. */
export function createAllowedUpdateBlockedRules(): string {
  return [
    'PRODUCT MODE (Create + Read / analysis; Update off):',
    'You help the distributor create NEW records via Fill form fields, and analyse THEIR account from context.',
    'Create: when they ask to add a buyer, supplier, product, offer rate, campaign, order, sales agent, or sales team, prepare Fill form fields only. Do not save. Do not invent an id.',
    'Update: do not edit existing buyers, products, offers, orders, or other records from chat. If they ask to change an existing record, refuse briefly and tell them to edit in the dashboard (or ask an analysis question).',
    'Read / analysis: answer from the account context. Do not invent buyers, suppliers, products, offers, agents, prices, stock, or revenue.',
    'Delete: never delete or remove records. Tell them to delete manually in the dashboard if needed.',
    'Places prospecting (list/search outlets) may return Fill form suggestions for new prospects.',
    'Workflow canvas edits (plan JSON) are allowed only when they are on the automation canvas.',
  ].join('\n');
}

/** Full Create + Read + Update mode (current product default). */
export function fullCrudModeRules(): string {
  return [
    'PRODUCT MODE (Create + Read / analysis + Update):',
    'You help the distributor create and update records via Fill form fields, and analyse THEIR account from context.',
    'Create: when they ask to add a buyer, supplier, product, offer rate, campaign, order, sales agent, or sales team, prepare Fill form fields only. Do not save. Do not invent an id.',
    'Update: when they ask to change an existing record, find that record and prepare Fill form fields with the identity needed to open it plus only the fields they want changed. Do not create a second copy. Do not say it was already saved.',
    'Read / analysis: answer from the account context. Do not invent buyers, suppliers, products, offers, agents, prices, stock, or revenue.',
    'Delete: never delete or remove records. Tell them to delete manually in the dashboard if needed.',
    'Same chat may create or update many modules in sequence — follow the latest user request, not only the previous fill.',
    'Places prospecting (list/search outlets) may return Fill form suggestions for new prospects.',
    'Workflow canvas edits (plan JSON) are allowed only when they are on the automation canvas.',
  ].join('\n');
}

/** @deprecated */
export function analysisOnlyFormRules(): string {
  return createAllowedUpdateBlockedRules();
}
