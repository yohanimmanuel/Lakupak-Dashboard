/**
 * Lakupak AI product mode: analysis / read only.
 * Create + Update form fills are disabled until a reliable model path exists.
 * Flip to false to restore CRU handlers and create* JSON fills.
 */
export const LAKU_AI_ANALYSIS_ONLY = true;

export type AnalysisOnlyLocale = 'en' | 'id';

const CREATE_UPDATE_KINDS = new Set([
  'buyer_edit',
  'buyer_create',
  'supplier_create',
  'supplier_edit',
  'product_fill',
  'offer_rate_fill',
  'campaign_fill',
  'order_create',
  'order_edit',
  'sales_team',
  'sales_agent',
  'places',
]);

export function isCreateUpdateIntentKind(kind: string): boolean {
  return CREATE_UPDATE_KINDS.has(kind);
}

export function createUpdateDisabledReply(locale: AnalysisOnlyLocale): string {
  return locale === 'id'
    ? [
        'Saat ini Lakupak AI fokusokus pada analisis dan bacaan data akun Anda.',
        'Membuat atau mengedit pembeli, produk, penawaran, pesanan, dan formulir lain lewat chat dinonaktifkan dulu karena belum cukup andal.',
        'Silakan ubah data langsung di dasbor, atau tanya saya soal performa, omzet, produk, pembeli, stok, margin, atau tren.',
      ].join(' ')
    : [
        'Lakupak AI currently focuses on analysis and reading your account data.',
        'Creating or editing buyers, products, offers, orders, and other forms from chat is turned off for now because it is not reliable enough yet.',
        'Please change records in the dashboard, or ask me about performance, revenue, products, buyers, stock, margins, or trends.',
      ].join(' ');
}

/** System rules when CRU fills are off — analysis and read only. */
export function analysisOnlyFormRules(): string {
  return [
    'PRODUCT MODE (analysis / read only):',
    'You help the distributor understand THEIR business from account context. You do not create, edit, or fill forms for buyers, suppliers, products, offers, campaigns, orders, sales agents, or sales teams.',
    'If they ask to create, add, edit, update, change, or fill a record, refuse briefly and invite an analysis question instead. Do not emit createProspect, createProduct, createOffer, createSalesAgent, createSalesTeam, or placesSearch JSON.',
    'Read / analysis: answer from the account context. Do not invent buyers, suppliers, products, offers, agents, prices, stock, or revenue.',
    'Delete: never delete or remove records. Tell them to delete manually in the dashboard if needed.',
    'Workflow canvas edits (plan JSON) are allowed only when they are on the automation canvas. Off-canvas, prefer business analysis over automation drafting unless they clearly ask for a workflow.',
  ].join('\n');
}
