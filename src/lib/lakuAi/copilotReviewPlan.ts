import {
  validateWorkflowPlan,
  type WorkflowCanvasEdit,
  type WorkflowFieldUpdate,
  type WorkflowPlanStep,
} from '@/lib/lakuAi/workflowPlan';
import {
  extractProspectFillsFromReply,
  type ProspectFormFill,
} from '@/lib/salesJobs/prospectFormFill';
import {
  extractProductFillsFromReply,
  sanitizeProductFill,
  type ProductFormFill,
} from '@/lib/lakuAi/productFormFill';
import {
  extractOfferFillsFromReply,
  sanitizeOfferFill,
  type OfferFormFill,
} from '@/lib/lakuAi/offerFormFill';
import {
  extractSalesAgentFillsFromReply,
  extractSalesTeamFillsFromReply,
  sanitizeSalesAgentFill,
  sanitizeSalesTeamFill,
  type SalesAgentFormFill,
  type SalesTeamFormFill,
} from '@/lib/lakuAi/salesFormFill';
import {
  extractSupplierFillsFromReply,
  sanitizeSupplierFill,
  type SupplierFormFill,
} from '@/lib/lakuAi/supplierFormFill';
import {
  extractCampaignFillsFromReply,
  sanitizeCampaignFill,
  type CampaignFormFill,
} from '@/lib/lakuAi/campaignFormFill';
import {
  extractOrderFillsFromReply,
  sanitizeOrderFill,
  type OrderFormFill,
} from '@/lib/lakuAi/orderFormFill';

const STORAGE_KEY = 'laku-ai-review-plan';
const AI_MARK = '<!--laku-ai:';
const MARKER_STRIP = /\n*<!--laku-(?:ai|canvas):[\s\S]*-->\s*$/;

/** Remove complete or truncated `<!--laku-…-->` embeds so they never show in chat. */
export function stripLakuEmbedMarkers(text: string): string {
  if (!text) return text;
  let out = text.replace(/\n*<!--laku-[a-z0-9-]+:[\s\S]*?-->/gi, '');
  const incomplete = out.search(/<!--laku-[a-z0-9-]+:/i);
  if (incomplete >= 0) out = out.slice(0, incomplete);
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

function parseStoredEdit(value: unknown): WorkflowCanvasEdit | null {
  if (Array.isArray(value)) {
    const steps = validateWorkflowPlan(value);
    return steps ? { steps, name: null, description: null, updates: [] } : null;
  }
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const steps = validateWorkflowPlan(row.steps);
  const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : null;
  const description = typeof row.description === 'string' && row.description.trim() ? row.description.trim() : null;
  const updates = updatesFrom(row.updates);
  if (!steps && !name && !description && updates.length === 0) return null;
  return { steps, name, description, updates };
}

function parseStoredFill(value: unknown): ProspectFormFill | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const customerNumber = typeof row.customerNumber === 'string' ? row.customerNumber.trim() : '';
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  const storeName = typeof row.storeName === 'string' ? row.storeName.trim() : '';
  if (!customerNumber && !name && !storeName) return null;
  return {
    buyerId: typeof row.buyerId === 'string' && row.buyerId.trim() ? row.buyerId.trim() : null,
    customerNumber,
    name,
    storeName,
    phone: typeof row.phone === 'string' ? row.phone : '',
    address: typeof row.address === 'string' ? row.address : '',
    region: typeof row.region === 'string' ? row.region : '',
    buyerType: typeof row.buyerType === 'string' ? row.buyerType : '',
    subChannel: typeof row.subChannel === 'string' ? row.subChannel : '',
    outletExamples: typeof row.outletExamples === 'string' ? row.outletExamples : '',
    notes: typeof row.notes === 'string' ? row.notes : '',
  };
}

function parseStoredFills(value: unknown): ProspectFormFill[] {
  if (!Array.isArray(value)) return [];
  const fills: ProspectFormFill[] = [];
  for (const item of value) {
    const fill = parseStoredFill(item);
    if (fill) fills.push(fill);
    if (fills.length >= 12) break;
  }
  return fills;
}

function parseStoredProductFills(value: unknown): ProductFormFill[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      try {
        return sanitizeProductFill(item as ProductFormFill);
      } catch {
        return null;
      }
    })
    .filter((item): item is ProductFormFill => Boolean(item?.name))
    .slice(0, 3);
}

function parseStoredOfferFills(value: unknown): OfferFormFill[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => sanitizeOfferFill(item as OfferFormFill)).slice(0, 3);
}

function parseStoredSalesAgentFills(value: unknown): SalesAgentFormFill[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => sanitizeSalesAgentFill(item as SalesAgentFormFill))
    .filter((item): item is SalesAgentFormFill => Boolean(item))
    .slice(0, 3);
}

function parseStoredSalesTeamFills(value: unknown): SalesTeamFormFill[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => sanitizeSalesTeamFill(item as SalesTeamFormFill))
    .filter((item): item is SalesTeamFormFill => Boolean(item))
    .slice(0, 3);
}

function parseStoredSupplierFills(value: unknown): SupplierFormFill[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => sanitizeSupplierFill(item as SupplierFormFill))
    .filter((item): item is SupplierFormFill => Boolean(item))
    .slice(0, 6);
}

function parseStoredCampaignFills(value: unknown): CampaignFormFill[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => sanitizeCampaignFill(item as CampaignFormFill))
    .filter((item): item is CampaignFormFill => Boolean(item))
    .slice(0, 4);
}

function parseStoredOrderFills(value: unknown): OrderFormFill[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => sanitizeOrderFill(item as OrderFormFill))
    .filter((item): item is OrderFormFill => Boolean(item))
    .slice(0, 4);
}

/** Keeps canvas + form-fill actions on the saved reply so buttons survive history reload. */
export function packCanvasReply(
  text: string,
  edit: WorkflowCanvasEdit | null,
  prospectFills?: ProspectFormFill[] | null,
  productFills?: ProductFormFill[] | null,
  offerFills?: OfferFormFill[] | null,
  salesAgentFills?: SalesAgentFormFill[] | null,
  salesTeamFills?: SalesTeamFormFill[] | null,
  supplierFills?: SupplierFormFill[] | null,
  campaignFills?: CampaignFormFill[] | null,
  orderFills?: OrderFormFill[] | null,
): string {
  // Fill payloads live in the packed laku-ai marker / message fields — never leave HTML embeds in visible prose.
  const visible = stripLakuEmbedMarkers(text.replace(MARKER_STRIP, ''));
  const fills = parseStoredFills(prospectFills ?? []);
  const products = parseStoredProductFills(productFills ?? []);
  const offers = parseStoredOfferFills(offerFills ?? []);
  const agents = parseStoredSalesAgentFills(salesAgentFills ?? []);
  const teams = parseStoredSalesTeamFills(salesTeamFills ?? []);
  const suppliers = parseStoredSupplierFills(supplierFills ?? []);
  const campaigns = parseStoredCampaignFills(campaignFills ?? []);
  const orders = parseStoredOrderFills(orderFills ?? []);
  if (
    !edit &&
    fills.length === 0 &&
    products.length === 0 &&
    offers.length === 0 &&
    agents.length === 0 &&
    teams.length === 0 &&
    suppliers.length === 0 &&
    campaigns.length === 0 &&
    orders.length === 0
  ) {
    return visible;
  }
  return `${visible}\n\n${AI_MARK}${JSON.stringify({
    edit: edit ?? null,
    prospectFills: fills.length ? fills : null,
    productFills: products.length ? products : null,
    offerFills: offers.length ? offers : null,
    salesAgentFills: agents.length ? agents : null,
    salesTeamFills: teams.length ? teams : null,
    supplierFills: suppliers.length ? suppliers : null,
    campaignFills: campaigns.length ? campaigns : null,
    orderFills: orders.length ? orders : null,
  })}-->`;
}

/** Reads a saved reply. Older workflow replies recover their steps from the numbered list. */
export function readCanvasReply(content: string): {
  text: string;
  edit: WorkflowCanvasEdit | null;
  prospectFills: ProspectFormFill[];
  productFills: ProductFormFill[];
  offerFills: OfferFormFill[];
  salesAgentFills: SalesAgentFormFill[];
  salesTeamFills: SalesTeamFormFill[];
  supplierFills: SupplierFormFill[];
  campaignFills: CampaignFormFill[];
  orderFills: OrderFormFill[];
} {
  const withoutAiMarker = content.replace(MARKER_STRIP, '').trim();
  let edit: WorkflowCanvasEdit | null = null;
  let packedFills: ProspectFormFill[] = [];
  let packedProducts: ProductFormFill[] = [];
  let packedOffers: OfferFormFill[] = [];
  let packedAgents: SalesAgentFormFill[] = [];
  let packedTeams: SalesTeamFormFill[] = [];
  let packedSuppliers: SupplierFormFill[] = [];
  let packedCampaigns: CampaignFormFill[] = [];
  let packedOrders: OrderFormFill[] = [];

  const aiMatch = content.match(/<!--laku-ai:([\s\S]*?)-->\s*$/);
  if (aiMatch) {
    try {
      const parsed = JSON.parse(aiMatch[1]) as {
        edit?: unknown;
        prospectFills?: unknown;
        productFills?: unknown;
        offerFills?: unknown;
        salesAgentFills?: unknown;
        salesTeamFills?: unknown;
        supplierFills?: unknown;
        campaignFills?: unknown;
        orderFills?: unknown;
      };
      edit = parseStoredEdit(parsed.edit);
      packedFills = parseStoredFills(parsed.prospectFills);
      packedProducts = parseStoredProductFills(parsed.productFills);
      packedOffers = parseStoredOfferFills(parsed.offerFills);
      packedAgents = parseStoredSalesAgentFills(parsed.salesAgentFills);
      packedTeams = parseStoredSalesTeamFills(parsed.salesTeamFills);
      packedSuppliers = parseStoredSupplierFills(parsed.supplierFills);
      packedCampaigns = parseStoredCampaignFills(parsed.campaignFills);
      packedOrders = parseStoredOrderFills(parsed.orderFills);
    } catch {
      edit = null;
      packedFills = [];
      packedProducts = [];
      packedOffers = [];
      packedAgents = [];
      packedTeams = [];
      packedSuppliers = [];
      packedCampaigns = [];
      packedOrders = [];
    }
  } else {
    const canvasMatch = content.match(/<!--laku-canvas:([\s\S]*?)-->\s*$/);
    if (canvasMatch) {
      try {
        edit = parseStoredEdit(JSON.parse(canvasMatch[1]));
      } catch {
        edit = null;
      }
    }
  }

  const fromProspects = extractProspectFillsFromReply(withoutAiMarker);
  const fromProducts = extractProductFillsFromReply(fromProspects.text);
  const fromOffers = extractOfferFillsFromReply(fromProducts.text);
  const fromAgents = extractSalesAgentFillsFromReply(fromOffers.text);
  const fromTeams = extractSalesTeamFillsFromReply(fromAgents.text);
  const fromSuppliers = extractSupplierFillsFromReply(fromTeams.text);
  const fromCampaigns = extractCampaignFillsFromReply(fromSuppliers.text);
  const fromOrders = extractOrderFillsFromReply(fromCampaigns.text);
  const prospectFills = packedFills.length ? packedFills : fromProspects.prospectFills;
  const productFills = packedProducts.length ? packedProducts : fromProducts.productFills;
  const offerFills = packedOffers.length ? packedOffers : fromOffers.offerFills;
  const salesAgentFills = packedAgents.length ? packedAgents : fromAgents.salesAgentFills;
  const salesTeamFills = packedTeams.length ? packedTeams : fromTeams.salesTeamFills;
  const supplierFills = packedSuppliers.length ? packedSuppliers : fromSuppliers.supplierFills;
  const campaignFills = packedCampaigns.length ? packedCampaigns : fromCampaigns.campaignFills;
  const orderFills = packedOrders.length ? packedOrders : fromOrders.orderFills;
  const text = stripLakuEmbedMarkers(fromOrders.text);
  return {
    text,
    edit: edit ?? editFromWorkflowReply(text),
    prospectFills,
    productFills,
    offerFills,
    salesAgentFills,
    salesTeamFills,
    supplierFills,
    campaignFills,
    orderFills,
  };
}

const STEP_LABEL_TO_KEY: Record<string, string> = {
  'lakupak ai': 'agent',
  'low stock': 'trigger:stock_below',
  'stok rendah': 'trigger:stock_below',
  'buyer whatsapp questions': 'trigger:buyer_questions',
  'pertanyaan whatsapp pembeli': 'trigger:buyer_questions',
  'return accepted': 'trigger:return_accepted',
  'retur diterima': 'trigger:return_accepted',
  'new buyer': 'trigger:new_buyer',
  'pembeli baru': 'trigger:new_buyer',
  'order paid': 'trigger:order_paid',
  'pesanan dibayar': 'trigger:order_paid',
  'cart idle': 'trigger:cart_idle',
  'keranjang menganggur': 'trigger:cart_idle',
  'sales job created': 'trigger:sales_job_created',
  'pekerjaan penjualan dibuat': 'trigger:sales_job_created',
  'replenish stock': 'action:replenish_stock',
  'isi ulang stok': 'action:replenish_stock',
  'whatsapp the buyer': 'action:whatsapp_buyer',
  'whatsapp ke pembeli': 'action:whatsapp_buyer',
  'share a product': 'action:share_product_whatsapp',
  'bagikan produk': 'action:share_product_whatsapp',
  'notify the dashboard': 'action:notify_dashboard',
  'beri tahu dasbor': 'action:notify_dashboard',
  'assign an agent': 'action:assign_agent_whatsapp',
  'tugaskan agent': 'action:assign_agent_whatsapp',
  'open 24h customer service': 'action:cs_24h_window',
  'buka layanan pelanggan 24 jam': 'action:cs_24h_window',
  'mark paid from proof': 'action:mark_paid_from_proof',
  'tandai lunas dari bukti': 'action:mark_paid_from_proof',
  'confirm the return': 'action:return_confirm_whatsapp',
  'konfirmasi retur': 'action:return_confirm_whatsapp',
  'send a cart win-back': 'action:cart_winback',
  'kirim ajakan kembali keranjang': 'action:cart_winback',
  'assign sales job': 'action:assign_sales_job',
  'tugaskan pekerjaan penjualan': 'action:assign_sales_job',
  whatsapp: 'app:app_webhook',
  gmail: 'app:app_email',
  'if the buyer asks for a person': 'condition:yes_no',
  'jika pembeli minta berbicara dengan orang': 'condition:yes_no',
  'stay in customer service': 'end:stay_in_cs',
  'tetap di layanan pelanggan': 'end:stay_in_cs',
  'stop the run': 'end:stop',
  'hentikan proses': 'end:stop',
};

function stepFromLabel(label: string): WorkflowPlanStep | null {
  const key = STEP_LABEL_TO_KEY[label.trim().toLowerCase()];
  if (!key) return null;
  if (key === 'agent') return { kind: 'agent' };
  const [kind, type] = key.split(':');
  if (kind === 'trigger' || kind === 'action' || kind === 'app' || kind === 'condition' || kind === 'end') {
    return { kind, type } as WorkflowPlanStep;
  }
  return null;
}

/** Rebuilds a canvas draft from a saved workflow reply that has no stored plan. */
export function editFromWorkflowReply(text: string): WorkflowCanvasEdit | null {
  const steps: WorkflowPlanStep[] = [];
  for (const line of text.split('\n')) {
    const match = line.trim().match(/^\d+\.\s+(.+)$/);
    if (!match) continue;
    const step = stepFromLabel(match[1]);
    if (!step) return null;
    steps.push(step);
  }
  const plan = validateWorkflowPlan(steps);
  if (!plan) return null;
  const nameMatch = text.match(/(?:Workflow name|Nama alur kerja):\s*(.+?)\.\s*(?:\n|$)/);
  const descriptionMatch = text.match(/(?:^|\n)(?:Description|Deskripsi):\s*([^\n]+)/);
  return {
    steps: plan,
    name: nameMatch?.[1]?.trim() || null,
    description: descriptionMatch?.[1]?.trim() || null,
    updates: [],
  };
}

function updatesFrom(value: unknown): WorkflowFieldUpdate[] {
  if (!Array.isArray(value)) return [];
  const updates: WorkflowFieldUpdate[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const type = String(row.type ?? '').trim();
    const config = row.config;
    if (!type || !config || typeof config !== 'object' || Array.isArray(config)) continue;
    updates.push({ type, config: config as Record<string, unknown> });
  }
  return updates;
}

/** Hands a custom draft from the Copilot page to the canvas. The canvas reads it once. */
export function writeCopilotReviewPlan(edit: WorkflowCanvasEdit): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(edit));
  } catch {
    // Review still opens the canvas. A blocked store only skips this draft.
  }
}

export function takeCopilotReviewPlan(): WorkflowCanvasEdit | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    return parseStoredEdit(JSON.parse(raw));
  } catch {
    return null;
  }
}

export type { WorkflowPlanStep };
