/**
 * Deterministic intent routing for Lakupak AI.
 * Free OpenRouter models are unreliable at emitting create* JSON, so create/update
 * paths should be chosen here before (or instead of) relying on model tool JSON.
 */

export type AssistantHistoryRow = { role: string; content: string };

export type AiIntent =
  | { kind: 'delete' }
  | { kind: 'buyer_edit' }
  | { kind: 'buyer_create' }
  | { kind: 'places' }
  | { kind: 'supplier_create' }
  | { kind: 'supplier_edit' }
  | { kind: 'product_fill' }
  | { kind: 'offer_rate_fill' }
  | { kind: 'campaign_fill' }
  | { kind: 'sales_team' }
  | { kind: 'sales_agent' }
  | { kind: 'order_create' }
  | { kind: 'order_edit' }
  | { kind: 'analysis' }
  | { kind: 'workflow' }
  | { kind: 'general' };

const CREATE = /\b(buat(?:kan)?|bikin|tambah(?:kan)?|create|add|new|baru)\b/i;
const EDIT =
  /\b(edit(?:kan)?|ubah(?:kan)?|update|perbarui|perbaharui|sunting|change|ganti|set|beri(?:kan)?|kasih|assign|give|put)\b/i;
const BUYER_FIELD =
  /\b(segment|segmen|subchannel|sub[\s-]?channel|main[\s-]?channel|saluran|channel|retail(?:er)?\s*gt|retail(?:er)?\s*mt|business\s*type|tipe\s*bisnis)\b/i;
const BUYER_NOUN = /\b(buyer|buyers|pembeli|client|klien)\b/i;
const ANALYZE =
  /\b(analy[sz]e|analisis|analisa|insight|performance|performa|trend|tren|margin|revenue|pendapatan|omzet|sku(?:s)?|variants?|varian|sales\s+mix|top\s+product|berapa|how\s+many|ringkas|summary|ringkasan|compare|banding(?:kan)?|growth|pertumbuhan|slow(?:\s*moving)?|bestseller|terlaris|unpaid|belum\s*bayar|outstanding|pipeline|forecast|proyeksi|why|kenapa|mengapa|recommend|rekomendasi|saran|opportunity|peluang|risk|risiko|healthy|sehat|lemah|weak|strong|kuat)\b/i;

function lastUserBlob(message: string, history: AssistantHistoryRow[]): string {
  const prior = history
    .filter((row) => row.role === 'user')
    .map((row) => row.content)
    .slice(-6);
  return [...prior, message].join('\n');
}

function historyHas(history: AssistantHistoryRow[], pattern: RegExp): boolean {
  return history.some((row) => pattern.test(row.content));
}

/**
 * When the user starts a new create/edit for a different module, ignore sticky
 * history from the previous fill — same chat can create many record types.
 */
function explicitModuleCreate(text: string): AiIntent['kind'] | null {
  if (!CREATE.test(text)) return null;
  if (
    /\b(sales\s*team|tim\s+penjualan|tim\s+sales)\b/i.test(text) ||
    (/\btim\b/i.test(text) && /\b(penjualan|sales|agen)\b/i.test(text))
  ) {
    return 'sales_team';
  }
  if (/\b(sales\s*agent|agen\s+penjualan|salesman|tenaga\s+penjualan)\b/i.test(text)) {
    return 'sales_agent';
  }
  if (/\b(campaign|kampanye|banner\s+promo|homepage\s+banner)\b/i.test(text)) {
    return 'campaign_fill';
  }
  if (
    /\b(offer|penawaran|client\s+rate|rate)\b/i.test(text) ||
    (/\b(diskon|discount|promo)\b/i.test(text) && /\b(buy|beli)\s*\d+/i.test(text))
  ) {
    return 'offer_rate_fill';
  }
  if (/\b(product|produk|variant|varian)\b/i.test(text) && !/\b(offer|penawaran)\b/i.test(text)) {
    return 'product_fill';
  }
  if (/\b(supplier|pemasok|vendor)\b/i.test(text)) return 'supplier_create';
  if (/\b(order|pesanan|sales\s+order)\b/i.test(text) && !/\bsales\s*agent|agen\b/i.test(text)) {
    return 'order_create';
  }
  if (
    /\b(buyer|pembeli|prospect|prospek|client|klien)\b/i.test(text) &&
    !/\b(find|search|cari|list|daftar|offer|penawaran|rate)\b/i.test(text)
  ) {
    return 'buyer_create';
  }
  return null;
}

/** Ranked intent for the current turn. Higher-priority matches win. */
export function classifyAssistantIntent(
  message: string,
  history: AssistantHistoryRow[] = [],
  opts?: { onCanvas?: boolean },
): AiIntent {
  const text = String(message ?? '').trim();
  if (!text) return { kind: 'general' };

  if (opts?.onCanvas) return { kind: 'workflow' };

  if (
    /\b(delete|remove|hapus|hilangkan|buang)\b/i.test(text) &&
    /\b(buyer|pembeli|supplier|pemasok|product|produk|offer|penawaran|campaign|kampanye|order|pesanan|sales|agen|tim|team|prospect|prospek)\b/i.test(
      text,
    )
  ) {
    return { kind: 'delete' };
  }

  if (/\b(workflow|otomasi|automation|canvas)\b/i.test(text)) {
    return { kind: 'workflow' };
  }

  // New creates always win over sticky history from an earlier fill in this chat.
  const created = explicitModuleCreate(text);
  if (created) return { kind: created };

  // Sales team / agent edits (create already handled above).
  if (
    (/\b(sales\s*agent|agen\s+penjualan|salesman|tenaga\s+penjualan)\b/i.test(text) && EDIT.test(text)) ||
    (historyHas(history, /Formulir agen penjualan|sales agent form for/i) &&
      !/\b(produk|product|penawaran|offer|pembeli|buyer|supplier|order|campaign|kampanye|pesanan)\b/i.test(text))
  ) {
    return { kind: 'sales_agent' };
  }

  if (EDIT.test(text) && BUYER_NOUN.test(text)) {
    return { kind: 'buyer_edit' };
  }
  // "berikan sub-channel minimarket kepada buyer Yohan" — field + buyer, no classic edit verb.
  if (BUYER_FIELD.test(text) && BUYER_NOUN.test(text)) {
    return { kind: 'buyer_edit' };
  }
  // "editkan untuk Jane, ganti subchannel ke Semi wholesale" — edit verb + field, name only.
  if (EDIT.test(text) && BUYER_FIELD.test(text)) {
    return { kind: 'buyer_edit' };
  }
  if (
    historyHas(
      history,
      /existing buyer|sudah ada|could not find that buyer|tidak menemukan pembeli|which buyer|pembeli yang mana|Focused buyer|<!--laku-prospects:|punya beberapa subchannel|has several subchannels|Sebutkan yang mana|Which one\?/i,
    ) &&
    (/\b(segment|segmen|subchannel|sub[\s-]?channel|retail|gt|mt|nama|pemilik|owner|store|toko|outlet|ganti|ubah|change|balik|lagi|wholesale|semi)\b/i.test(
      text,
    ) ||
      /^[A-Za-z][\w'.-]*(?:\s+[A-Za-z][\w'.-]*){0,4}$/.test(text))
  ) {
    return { kind: 'buyer_edit' };
  }

  if (EDIT.test(text) && /\b(supplier|pemasok|vendor)\b/i.test(text)) {
    return { kind: 'supplier_edit' };
  }
  if (
    historyHas(history, /supplier form|formulir pemasok|supplier fill/i) &&
    /\b(phone|telepon|email|address|alamat|status|name|nama)\b/i.test(text)
  ) {
    return { kind: 'supplier_edit' };
  }

  if (EDIT.test(text) && /\b(campaign|kampanye)\b/i.test(text)) {
    return { kind: 'campaign_fill' };
  }
  // Sticky campaign follow-ups only — never after the user starts another module.
  if (
    historyHas(history, /campaign form|formulir kampanye|<!--laku-campaigns:/i) &&
    /\b(subtitle|subjudul|judul|title|diskon|discount|banner|deadline|batas|kampanye|campaign)\b/i.test(text)
  ) {
    return { kind: 'campaign_fill' };
  }

  if (EDIT.test(text) && /\b(offer|penawaran|diskon|discount|client\s+rate|rate)\b/i.test(text)) {
    return { kind: 'offer_rate_fill' };
  }
  if (
    historyHas(history, /<!--laku-offers:|Prepared offer form|formulir penawaran|offer form/i) &&
    /\b(discount|diskon|percent|buyer|product|offer|penawaran|beli|buy)\b/i.test(text)
  ) {
    return { kind: 'offer_rate_fill' };
  }

  if (EDIT.test(text) && /\b(product|produk|variant|varian)\b/i.test(text)) {
    return { kind: 'product_fill' };
  }
  if (
    historyHas(history, /<!--laku-products:|already in the catalog|sudah ada di katalog|Prepared product form/i) &&
    /\b(price|harga|stock|stok|carton|moq|segment|varian|variant)\b/i.test(text)
  ) {
    return { kind: 'product_fill' };
  }

  if (EDIT.test(text) && /\b(order|pesanan)\b/i.test(text)) {
    return { kind: 'order_edit' };
  }

  if (
    /\b(find|search|cari|list|daftar|prospect)\b/i.test(text) &&
    /\b(warung|minimarket|retailer|outlet|toko|buyer|pembeli|restaurant|resto)\b/i.test(text)
  ) {
    return { kind: 'places' };
  }

  if (ANALYZE.test(text) || ANALYZE.test(lastUserBlob(text, history))) {
    return { kind: 'analysis' };
  }

  return { kind: 'general' };
}

/** Context packs the analysis path should prefer for free-model efficiency. */
export function analysisFocusForMessage(message: string): Array<
  'financial' | 'customers' | 'products' | 'orders' | 'suppliers' | 'sales' | 'offers' | 'assortment'
> {
  const text = message.toLowerCase();
  const focus: Array<
    'financial' | 'customers' | 'products' | 'orders' | 'suppliers' | 'sales' | 'offers' | 'assortment'
  > = [];
  if (
    /\b(revenue|pendapatan|omzet|margin|profit|laba|financial|keuangan|payment|pembayaran|unpaid|belum\s*bayar|outstanding|growth|pertumbuhan)\b/.test(
      text,
    )
  ) {
    focus.push('financial');
  }
  if (/\b(buyer|pembeli|customer|klien|client|segment|retail|warung|minimarket)\b/.test(text)) {
    focus.push('customers');
  }
  if (/\b(product|produk|sku|catalog|katalog|stock|stok|bestseller|terlaris|slow)\b/.test(text)) {
    focus.push('products');
  }
  if (/\b(order|pesanan|shipment|pengiriman|delivery|pipeline)\b/.test(text)) focus.push('orders');
  if (/\b(supplier|pemasok|vendor)\b/.test(text)) focus.push('suppliers');
  if (/\b(sales\s*agent|agen|tim\s+sales|sales\s*team|territory)\b/.test(text)) focus.push('sales');
  if (/\b(offer|penawaran|campaign|kampanye|discount|diskon|promo)\b/.test(text)) focus.push('offers');
  if (
    /\b(assortment|penetrat|matching|kecocokan|asortimen|asortmen|penetrasi|peluang|opportunity|reactivation|reaktivasi)\b/.test(
      text,
    )
  ) {
    focus.push('assortment');
  }
  if (!focus.length) focus.push('financial', 'orders', 'products', 'customers');
  return focus;
}
