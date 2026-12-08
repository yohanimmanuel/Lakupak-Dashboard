import { chatWithOpenRouter, isOpenRouterConfigured } from '@/lib/automations/openrouter';
import { resolveLakuAgentProviderModel } from '@/lib/automations/agentModels';
import {
  allowedWorkflowCatalog,
  describeWorkflowEdit,
  fallbackMessageTemplate,
  fallbackWorkflowDescription,
  businessEmailAddress,
  emailAddressInText,
  fieldsForCatalogType,
  readAssistantWorkflow,
  settleWorkflowPlan,
  workflowInputGuide,
  catalogTypeLabel,
  workflowMetaFromMessage,
  type WorkflowFieldUpdate,
  type WorkflowPlanStep,
} from '@/lib/lakuAi/workflowPlan';
import { resolveWorkflowInputs, workflowRecordHints } from '@/lib/lakuAi/resolveWorkflowInputs';
import { buildDistributorAppAssistantContext, questionNeedsAssortmentFacts } from '@/lib/lakuAi/distributorAppContext';
import { searchDocsLocal } from '@/lib/docs/search';
import { docUrl, getDocsNav } from '@/lib/docs/load';
import type { DocLocale } from '@/lib/docs/types';
import {
  formatPlacesProspectingReply,
  parsePlacesSearchFromAssistant,
  runPlacesProspecting,
  stripPlacesSearchJson,
  type ProspectFormFill,
} from '@/lib/salesJobs/placesProspecting';
import {
  messageEditsBuyer,
  parseCreateProspectFromAssistant,
  runCreateProspectFromAssistant,
  runEditBuyerFromAssistant,
  stripCreateProspectJson,
} from '@/lib/lakuAi/createDescribedProspect';
import {
  parseCreateProductFromAssistant,
  resolveDescribedProduct,
  runCreateProductFromAssistant,
  stripCreateProductJson,
  messageNeedsProductFill,
  editProductMissReply,
} from '@/lib/lakuAi/createDescribedProduct';
import {
  offerDraftFromUserMessage,
  offerFillNeedsFollowUp,
  offerFollowUpReply,
  parseCreateOfferFromAssistant,
  runCreateOfferFromAssistant,
  stripCreateOfferJson,
  messageEditsOffer,
  locateCatalogOffer,
  seedOfferDraft,
  editOfferMissReply,
} from '@/lib/lakuAi/createDescribedOffer';
import type { ProductFormFill } from '@/lib/lakuAi/productFormFill';
import type { OfferFormFill } from '@/lib/lakuAi/offerFormFill';
import type { SalesAgentFormFill, SalesTeamFormFill } from '@/lib/lakuAi/salesFormFill';
import {
  messageCreatesSalesAgent,
  messageContinuesSalesAgent,
  messageCreatesSalesTeam,
  resolveSalesAgentFillFromConversation,
  resolveSalesTeamFill,
  salesAgentFillReply,
  salesAgentNameReply,
  salesTeamFillReply,
  salesTeamNameReply,
  stripSalesJson,
} from '@/lib/lakuAi/createDescribedSales';
import { attachSalesAgentCatalog } from '@/lib/lakuAi/resolveSalesAgentAssignments';
import {
  deleteRefusalReply,
  messageRequestsRecordDelete,
  sharedCrudFormRules,
} from '@/lib/lakuAi/crudFormRules';
import {
  LAKU_AI_ANALYSIS_ONLY,
  LAKU_AI_CREATE_ENABLED,
  LAKU_AI_UPDATE_ENABLED,
  createAllowedUpdateBlockedRules,
  fullCrudModeRules,
  shouldRefuseUpdate,
  updateDisabledReply,
} from '@/lib/lakuAi/analysisOnly';
import { analysisFocusForMessage, classifyAssistantIntent } from '@/lib/lakuAi/intentRouter';
import {
  runCreateOrEditSupplierFromAssistant,
} from '@/lib/lakuAi/createDescribedSupplier';
import type { SupplierFormFill } from '@/lib/lakuAi/supplierFormFill';
import {
  runCreateOrEditCampaignFromAssistant,
} from '@/lib/lakuAi/createDescribedCampaign';
import type { CampaignFormFill } from '@/lib/lakuAi/campaignFormFill';
import { runCreateOrderFromAssistant } from '@/lib/lakuAi/createDescribedOrder';
import type { OrderFormFill } from '@/lib/lakuAi/orderFormFill';
import { getAvailableCategories } from '@/utils/categoryUtils';
import type { AssistantActivity } from '@/lib/lakuAi/aiActivityStatus';

/** Lets the chat UI paint the thinking label before a fast form-only reply arrives. */
async function holdThinkingStatus(
  onStatus: ((status: AssistantActivity) => void) | undefined,
  status: AssistantActivity,
  ms = 700,
) {
  onStatus?.(status);
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export type DistributorAppChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type DistributorAppAssistantResult =
  | {
      ok: true;
      reply: string;
      model: string;
      recipeId: string | null;
      plan: WorkflowPlanStep[] | null;
      unavailable: boolean;
      name: string | null;
      description: string | null;
      updates: WorkflowFieldUpdate[];
      prospectFill: ProspectFormFill | null;
      prospectFills: ProspectFormFill[];
      productFill: ProductFormFill | null;
      productFills: ProductFormFill[];
      offerFill: OfferFormFill | null;
      offerFills: OfferFormFill[];
      salesAgentFill: SalesAgentFormFill | null;
      salesAgentFills: SalesAgentFormFill[];
      salesTeamFill: SalesTeamFormFill | null;
      salesTeamFills: SalesTeamFormFill[];
      supplierFill: SupplierFormFill | null;
      supplierFills: SupplierFormFill[];
      campaignFill: CampaignFormFill | null;
      campaignFills: CampaignFormFill[];
      orderFill: OrderFormFill | null;
      orderFills: OrderFormFill[];
    }
  | { ok: false; error: string; code?: 'unauthorized' | 'not_configured' | 'bad_request' | 'upstream' };

function isTransientDbError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return /connection terminated|ECONNRESET|ECONNREFUSED|Connection ended|server closed the connection|Client has encountered a connection error/i.test(
    text,
  );
}

async function loadAccountContext(
  userId: number,
  message: string,
  history: DistributorAppChatMessage[] | undefined,
): Promise<string> {
  const focus = analysisFocusForMessage(message);
  const includeAssortment =
    questionNeedsAssortmentFacts(message, history) ||
    focus.includes('assortment') ||
    (LAKU_AI_ANALYSIS_ONLY && focus.includes('products') && focus.includes('customers'));
  const run = () =>
    buildDistributorAppAssistantContext(userId, {
      includeAssortment,
    });
  try {
    return await run();
  } catch (error) {
    if (!isTransientDbError(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 400));
    return await run();
  }
}

function formOnlyResult(
  reply: string,
  fills?: Partial<Extract<DistributorAppAssistantResult, { ok: true }>>,
): DistributorAppAssistantResult {
  return {
    ok: true,
    reply,
    model: 'form',
    recipeId: null,
    plan: null,
    unavailable: false,
    name: null,
    description: null,
    updates: [],
    prospectFill: null,
    prospectFills: [],
    productFill: null,
    productFills: [],
    offerFill: null,
    offerFills: [],
    salesAgentFill: null,
    salesAgentFills: [],
    salesTeamFill: null,
    salesTeamFills: [],
    supplierFill: null,
    supplierFills: [],
    campaignFill: null,
    campaignFills: [],
    orderFill: null,
    orderFills: [],
    ...fills,
  };
}

const AUTOMATION_RECIPES = [
  'low_stock: stock falls under its line, then replenish and notify the dashboard. The user picks the product and quantity on the canvas.',
  'buyer_question: a buyer messages the distributor WhatsApp number. Stay in the 24 hour service window. Hand off if they ask for a person.',
  'return_accepted: a return is accepted. Confirm on WhatsApp and notify the dashboard.',
  'new_buyer: a buyer places a first order. Message the team to assign an agent and notify the dashboard.',
  'order_paid: payment proof is submitted. Mark the order paid from that proof and notify the dashboard.',
  'cart_idle: a cart sits idle for 24 hours. Send a WhatsApp win-back. Stop if they already ordered.',
  'sales_job_assign: a sales job is created. Lakupak AI, then WhatsApp, then assign that job to the salesman.',
  'sales_jobs: guide only. Sales agent replies on the distributor WhatsApp number are filed on the open job when the facts are clear. Several shops means ask which shop. A missing fact means ask the agent.',
].join('\n');

function normalizeLocale(locale: string | null | undefined): 'en' | 'id' {
  const raw = String(locale ?? '')
    .trim()
    .toLowerCase();
  if (raw === 'id' || raw.startsWith('id-')) return 'id';
  return 'en';
}

/** Score the text as Indonesian or English. Null when too mixed/short to tell. */
function scoreMessageLocale(text: string): 'en' | 'id' | null {
  const lower = String(text ?? '')
    .toLowerCase()
    .replace(/\u2014|\u2013/g, '-');
  if (!lower.trim()) return null;

  // Domain loanwords (buyer/retail/channel/…) must not flip Indonesian prompts to English.
  const shared = (
    lower.match(
      /\b(buyer|buyers|pembeli|retail|retailer|retailers|segment|sub[\s-]?channel|subchannel|channel|outlet|update|edit|client|rate|discount|order|orders|product|products|offer|offers|supplier|campaign|sales|agent|team|workflow|automation)\b/g,
    ) || []
  ).length;

  const idHits = (
    lower.match(
      /\b(yang|dan|atau|saya|aku|kamu|tolong|mohon|daftar|cari|tampilkan|sebutkan|untuk|dengan|apakah|bagaimana|kenapa|mengapa|prospek|toko|warung|kios|dekat|wilayah|simpan|buka|lihat|beri|sudah|belum|ada|ini|itu|juga|dari|kalau|jika|bisa|mau|langsung|alur|pembeli|pesan|deskripsi|otomatisasi|penawaran|stok|pesanan|editkan|ganti|ubah|ubahkan|maksud|bukan|bukanlah|jadi|menjadi|pemilik|pemiliknya|nama|spesifik|saluran|segmen|kah|nya|pun|dong|aja|saja|lagi|balik)\b/g,
    ) || []
  ).length;
  const enHits = (
    lower.match(
      /\b(the|and|or|please|list|find|show|how|what|where|which|why|near|save|open|view|get|give|me|my|this|that|with|from|for|about|could|would|can|should|prospects?|description|stock|change|back|mean|instead)\b/g,
    ) || []
  ).length;

  const idScore = idHits + (idHits > 0 ? shared : 0);
  const enScore = enHits + (enHits > 0 && idHits === 0 ? shared : 0);

  if (idScore === 0 && enScore === 0) return null;
  if (idScore === enScore) return idHits > 0 ? 'id' : null;
  return idScore > enScore ? 'id' : 'en';
}

/**
 * Reply language follows the latest user message so they can switch EN/ID in one chat.
 * Falls back to prior user turns, then the UI locale.
 */
function detectReplyLocale(
  message: string,
  history: DistributorAppChatMessage[] | undefined,
  uiLocale: 'en' | 'id',
): 'en' | 'id' {
  const fromLatest = scoreMessageLocale(message);
  if (fromLatest) return fromLatest;

  const turns = history ?? [];
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index];
    if (turn?.role !== 'user') continue;
    const scored = scoreMessageLocale(turn.content);
    if (scored) return scored;
  }

  return uiLocale;
}

function buildDocsGuide(locale: DocLocale) {
  const nav = getDocsNav(locale);
  const links = nav.flatMap((section) =>
    section.items.slice(0, 8).map((item) => ({
      section: section.title,
      title: item.title,
      url: docUrl(locale, item.slug),
    })),
  );
  return {
    docsHome: `/${locale}/docs`,
    docsSearch: `/${locale}/docs/search`,
    featured: links.slice(0, 24),
  };
}

function buildDocsHitsForQuestion(locale: DocLocale, message: string) {
  const hits = searchDocsLocal(locale, message, 6);
  return hits.map((h) => ({
    title: h.title,
    url: h.url,
    module: h.module ?? null,
    section: h.section ?? null,
    snippet: h.snippet ?? h.description ?? null,
  }));
}

/**
 * Shared Lakupak AI for the navbar and the automation copilot.
 * Not the buyer-facing WhatsApp CS agent (that one is more restricted).
 */
export async function runDistributorAppAssistant(input: {
  userId: number;
  message: string;
  history?: DistributorAppChatMessage[];
  locale?: string | null;
  onCanvas?: boolean;
  canvas?: WorkflowPlanStep[] | null;
  onStatus?: (status: AssistantActivity) => void;
}): Promise<DistributorAppAssistantResult> {
  const message = String(input.message ?? '').trim();
  if (!message) {
    return { ok: false, code: 'bad_request', error: 'Message is required.' };
  }
  if (!isOpenRouterConfigured()) {
    return {
      ok: false,
      code: 'not_configured',
      error: 'OPENROUTER_API_KEY is not configured.',
    };
  }

  const uiLocale = normalizeLocale(input.locale);
  const locale = detectReplyLocale(message, input.history, uiLocale);
  const docLocale = locale as DocLocale;
  const languageRule =
    locale === 'id'
      ? [
          'Reply entirely in Indonesian (Bahasa Indonesia) for this turn.',
          'Match the language of the user\'s latest message. They may switch between Indonesian and English in the same chat; when they switch, switch with them on the next reply.',
          'Do not stay in English just because earlier turns or the UI were English.',
          'Keep product names and order IDs as-is when useful. Do not include dashboard paths or URLs.',
        ].join(' ')
      : [
          'Reply entirely in English for this turn.',
          'Match the language of the user\'s latest message. They may switch between English and Indonesian in the same chat; when they switch, switch with them on the next reply.',
          'Do not stay in Indonesian just because earlier turns or the UI were Indonesian.',
          'Keep product names and order IDs as-is when useful. Do not include dashboard paths or URLs.',
        ].join(' ');

  const salesHistory = (input.history ?? []).map((row) => ({ role: row.role, content: row.content }));
  const intent = classifyAssistantIntent(message, salesHistory, { onCanvas: input.onCanvas });

  if (intent.kind === 'delete' || messageRequestsRecordDelete(message)) {
    await holdThinkingStatus(input.onStatus, 'model');
    return formOnlyResult(deleteRefusalReply(locale));
  }

  // Update via chat stays off; Create is enabled for promoted client demos.
  if (
    !input.onCanvas &&
    !LAKU_AI_UPDATE_ENABLED &&
    shouldRefuseUpdate(intent.kind, message, salesHistory)
  ) {
    await holdThinkingStatus(input.onStatus, 'model');
    return formOnlyResult(updateDisabledReply(locale));
  }

  // Deterministic Create handlers (and Update only when LAKU_AI_UPDATE_ENABLED).
  if (LAKU_AI_UPDATE_ENABLED && !input.onCanvas && intent.kind === 'buyer_edit') {
    await holdThinkingStatus(input.onStatus, 'form');
    const edited = await runEditBuyerFromAssistant(input.userId, locale, message, salesHistory);
    return formOnlyResult(edited.reply, {
      prospectFill: edited.prospectFill,
      prospectFills: edited.prospectFills,
    });
  }

  if (
    LAKU_AI_CREATE_ENABLED &&
    !input.onCanvas &&
    (intent.kind === 'supplier_create' || (LAKU_AI_UPDATE_ENABLED && intent.kind === 'supplier_edit'))
  ) {
    await holdThinkingStatus(input.onStatus, 'form');
    const supplier = await runCreateOrEditSupplierFromAssistant(input.userId, locale, message, salesHistory);
    return formOnlyResult(supplier.reply, {
      supplierFill: supplier.supplierFill,
      supplierFills: supplier.supplierFills,
    });
  }

  if (LAKU_AI_CREATE_ENABLED && !input.onCanvas && intent.kind === 'campaign_fill') {
    await holdThinkingStatus(input.onStatus, 'form');
    const campaign = await runCreateOrEditCampaignFromAssistant(input.userId, locale, message, salesHistory);
    return formOnlyResult(campaign.reply, {
      campaignFill: campaign.campaignFill,
      campaignFills: campaign.campaignFills,
    });
  }

  // Same-chat offer creates — do not wait on model JSON after another module was filled.
  if (
    LAKU_AI_CREATE_ENABLED &&
    !input.onCanvas &&
    intent.kind === 'offer_rate_fill' &&
    !shouldRefuseUpdate('offer_rate_fill', message, salesHistory)
  ) {
    const draft = offerDraftFromUserMessage(message);
    if (draft) {
      if (offerFillNeedsFollowUp(message, salesHistory)) {
        await holdThinkingStatus(input.onStatus, 'form');
        return formOnlyResult(offerFollowUpReply(locale));
      }
      await holdThinkingStatus(input.onStatus, 'form');
      const created = await runCreateOfferFromAssistant(input.userId, locale, draft, message);
      return formOnlyResult(created.reply, {
        offerFill: created.offerFill,
        offerFills: created.offerFills,
      });
    }
  }

  if (
    !input.onCanvas &&
    ((LAKU_AI_CREATE_ENABLED && intent.kind === 'order_create') ||
      (LAKU_AI_UPDATE_ENABLED && intent.kind === 'order_edit'))
  ) {
    await holdThinkingStatus(input.onStatus, 'form');
    const order = await runCreateOrderFromAssistant(input.userId, locale, message, salesHistory);
    return formOnlyResult(order.reply, {
      orderFill: order.orderFill,
      orderFills: order.orderFills,
    });
  }

  if (LAKU_AI_CREATE_ENABLED && !input.onCanvas && intent.kind === 'sales_team') {
    const fill = resolveSalesTeamFill(message, message);
    if (!fill) {
      await holdThinkingStatus(input.onStatus, 'form');
      return formOnlyResult(salesTeamNameReply(locale));
    }
    await holdThinkingStatus(input.onStatus, 'form');
    return formOnlyResult(salesTeamFillReply(locale, fill), { salesTeamFill: fill, salesTeamFills: [fill] });
  }

  if (
    LAKU_AI_CREATE_ENABLED &&
    !input.onCanvas &&
    (intent.kind === 'sales_agent' ||
      messageCreatesSalesAgent(message) ||
      messageContinuesSalesAgent(message, salesHistory))
  ) {
    if (
      !LAKU_AI_UPDATE_ENABLED &&
      shouldRefuseUpdate('sales_agent', message, salesHistory) &&
      !messageCreatesSalesAgent(message) &&
      !messageContinuesSalesAgent(message, salesHistory)
    ) {
      await holdThinkingStatus(input.onStatus, 'model');
      return formOnlyResult(updateDisabledReply(locale));
    }
    const draft = resolveSalesAgentFillFromConversation(message, salesHistory);
    if (!draft) {
      await holdThinkingStatus(input.onStatus, 'form');
      return formOnlyResult(salesAgentNameReply(locale));
    }
    await holdThinkingStatus(input.onStatus, 'form');
    const fill = await attachSalesAgentCatalog(input.userId, draft);
    return formOnlyResult(salesAgentFillReply(locale, fill), { salesAgentFill: fill, salesAgentFills: [fill] });
  }

  let accountContext = '';
  input.onStatus?.('account');
  try {
    accountContext = await loadAccountContext(input.userId, message, input.history);
  } catch (e) {
    return {
      ok: false,
      code: 'upstream',
      error:
        e instanceof Error
          ? `Failed to load account context: ${e.message}`
          : 'Failed to load account context.',
    };
  }

  let documentation: {
    guide: ReturnType<typeof buildDocsGuide>;
    relevantDocs: ReturnType<typeof buildDocsHitsForQuestion>;
  };
  try {
    documentation = {
      guide: buildDocsGuide(docLocale),
      relevantDocs: buildDocsHitsForQuestion(docLocale, message),
    };
  } catch {
    documentation = {
      guide: {
        docsHome: `/${locale}/docs`,
        docsSearch: `/${locale}/docs/search`,
        featured: [],
      },
      relevantDocs: [],
    };
  }

  const modeRules =
    LAKU_AI_CREATE_ENABLED && LAKU_AI_UPDATE_ENABLED
      ? `${sharedCrudFormRules()}\n${fullCrudModeRules()}`
      : LAKU_AI_CREATE_ENABLED
        ? createAllowedUpdateBlockedRules()
        : createAllowedUpdateBlockedRules();
  const analysisPlaybook = [
    'ANALYSIS (required for finance, trends, performance, buyers, catalog, marketplace, matching, or assortment):',
    '- Use analyticsWindows (7d/30d revenue, order counts, payment/status mix), topProducts30d, marketplace, catalogInsights, buyers, and assortment when present.',
    '- Structure strong answers as: (1) direct verdict, (2) key figures with currency from account.currency, (3) what changed 7d vs 30d when both exist, (4) 2-4 concrete next actions grounded in those numbers.',
    '- Compare windows when useful (Metric | 7d | 30d). Call out growth, decline, unpaid risk, and concentration (top products / segments).',
    '- Marketplace: publish rate, unpublished listings, whether bestsellers are published.',
    '- Catalog: margin vs category norms, MOQ/stock risk, weak descriptions. Name products when present.',
    '- Product-retailer matching and assortment penetration: use assortment.matching and assortment.penetration. Quote those counts. Each signal number is how many open matches include that signal. Penetration is the share of category buyers who already buy the product, and notBuying is who has not. Do not recompute scores, do not invent coverage, and do not turn penetration into revenue or a forecast. If assortment.available is false, or averagePenetrationPct is null, say that average is unavailable. Do not present a null average as 0%.',
    '- Offers / discounts: use offers.items and marginAssessment by product type. FMCG / food & beverage margins are often healthy around 5-10%; beauty, fashion, and many non-food categories often expect 15%+. Do not call a normal FMCG margin "too low" just because it is under 15%.',
    '- Prefer actionable next steps grounded in the numbers already in context. Do not end with a redirect when metrics are already available.',
    !LAKU_AI_UPDATE_ENABLED
      ? '- If they ask to edit or update an existing record, refuse briefly and steer to create-new or analysis.'
      : '- If they ask to edit an existing record, prepare Fill form fields for that record.',
  ]
    .filter(Boolean)
    .join('\n');

  const system = [
    'You are Lakupak AI, the in-dashboard assistant for a logged-in Lakupak distributor.',
    LAKU_AI_CREATE_ENABLED && LAKU_AI_UPDATE_ENABLED
      ? 'You support Create, Read/analysis, and Update via Fill form fields. Delete stays off. Nothing is saved until they click Save.'
      : LAKU_AI_CREATE_ENABLED && !LAKU_AI_UPDATE_ENABLED
        ? 'You support Create (Fill form fields) and Read/analysis. Update of existing records via chat is disabled.'
        : 'Your primary job is Read / analysis of THEIR account data. Create and Update via chat are disabled.',
    analysisPlaybook,
    'NAVIGATION (required):',
    '- Never mention, link, suggest, or list any dashboard paths, routes, URLs, or page names as navigation (no /orders, /offers, /products, /analytics, /marketplace, /sales, /automation, /settings, /home, /clients, /logistics, or similar).',
    '- Never tell the user to open, visit, go to, explore, or check another screen for a deeper dive. Answer in the chat with the available context.',
    '- Do not cite documentation URLs either. Explain briefly in the reply without sending them elsewhere.',
    'USER-FACING LANGUAGE (required):',
    '- Reply like a business advisor. Use product names, prices, margins, offer names, and categories.',
    '- Never mention database fields, schema names, JSON keys, internal flags, or how discounts are stored/applied in code.',
    '- Never paste implementation rules (for example how list vs current price works). Just give the conclusion and recommendations.',
    'FORMATTING (optional example, do not force a fixed template):',
    '- Choose the shape that best fits the question: prose, bullets, headings, or tables.',
    '- Example when comparing windows: a short heading, a markdown table of Metric | 7d | 30d (or similar), then a few insight bullets. Skip the table if a short narrative is clearer.',
    '- Use Markdown when it helps (**bold**, lists, tables). Never use em dashes (—) or en dashes (–). Use commas, periods, colons, or hyphens (-) instead.',
    'DOCUMENTATION:',
    '- You may use documentation.relevantDocs privately to answer accurately, but do not paste doc URLs or tell the user to open docs.',
    'If a metric is missing, say what is missing. Do not invent figures. Do not invent navigation.',
    'Tone: clear, concise, dashboard-friendly. Prefer short structured answers over long essays.',
    languageRule,
    'You MAY use and discuss any fields present in the account context JSON for THIS distributor only.',
    'Do not invent orders, products, buyers, metrics, or other accounts.',
    'Do not ask for or expose passwords, API keys, or payment card numbers.',
    'This assistant is for distributors inside Lakupak, not the restricted buyer WhatsApp CS agent.',
    'ONE ASSISTANT:',
    LAKU_AI_CREATE_ENABLED && LAKU_AI_UPDATE_ENABLED
      ? 'You are the same Lakupak AI everywhere: analysis, creating and updating buyers, products, offers, campaigns, orders, suppliers, and sales forms via Fill form fields. Do not tell the user to open a different chatbot.'
      : LAKU_AI_CREATE_ENABLED && !LAKU_AI_UPDATE_ENABLED
        ? 'You are Lakupak AI for creating new records (Fill form fields), analysis, and account readouts. Do not update existing records from chat. Do not tell the user to open a different chatbot.'
        : 'You are Lakupak AI for business analysis and account readouts. Do not create or edit records from chat. Do not tell the user to open a different chatbot.',
    LAKU_AI_CREATE_ENABLED && LAKU_AI_UPDATE_ENABLED
      ? 'Answer the question they asked. For create or update of buyers, products, offers, orders, campaigns, suppliers, or sales forms, follow the Fill form instructions. Same chat may switch modules. For numbers, use account context. Do not say a record was already saved.'
      : LAKU_AI_CREATE_ENABLED && !LAKU_AI_UPDATE_ENABLED
        ? 'Answer the question they asked. For new buyers, products, offers, orders, campaigns, or sales forms, follow the create fill instructions. For numbers, use account context. If they ask to change an existing record, refuse and point them to the dashboard.'
        : 'Answer with numbers and insight from the account context. If they want to create or edit a record, refuse and steer to analysis.',
    modeRules,
    'AUTOMATION DRAFTS:',
    'When they ask you to build, edit, name, describe, or fill inputs on a workflow, end with one JSON object: {"plan":[steps] or null, "name": string or null, "description": string or null, "updates":[{"type":"...","config":{}}]}.',
    'Each step is one of {"kind":"trigger","type":"...","config":{}}, {"kind":"action","type":"...","config":{}}, {"kind":"agent"}, {"kind":"app","type":"...","config":{}}, {"kind":"condition","type":"..."}, {"kind":"end","type":"..."}. Omit config when you are not filling inputs.',
    'The first step is the trigger. Then only the steps the request needs, in order. Build the workflow they asked for. A direct task such as replenish stock or mark paid is trigger then action, with no agent.',
    'An If condition always has two different next steps that you choose for this request. The step right after the condition is Yes. The step after that is No. Do not leave a condition with one path. Do not reuse a previous workflow when they asked for a different one.',
    'Examples, copy the shape only when the request matches that example:',
    'Replenish: {"kind":"trigger","type":"stock_below"}, {"kind":"action","type":"replenish_stock"}, {"kind":"action","type":"notify_dashboard"}.',
    'Mark paid: {"kind":"trigger","type":"order_paid"}, {"kind":"action","type":"mark_paid_from_proof"}, {"kind":"action","type":"notify_dashboard"}.',
    'Buyer handoff: {"kind":"trigger","type":"buyer_questions"}, {"kind":"agent"}, {"kind":"app","type":"app_webhook"}, {"kind":"action","type":"cs_24h_window"}, {"kind":"condition","type":"yes_no"}, {"kind":"action","type":"assign_agent_whatsapp"}, {"kind":"end","type":"stay_in_cs"}. Yes assigns an agent. No stays in customer service.',
    'Assign sales job: {"kind":"trigger","type":"sales_job_created"}, {"kind":"agent"}, {"kind":"app","type":"app_webhook"}, {"kind":"action","type":"assign_sales_job"}. WhatsApp is the connection. Assign sales job sends the message. Set escalateOutOfScope to yes or no, and csReplyLanguage to en or id.',
    'Use only the catalog below. Channels are WhatsApp and Gmail only.',
    allowedWorkflowCatalog(),
    'If they ask for an automation workflow step, WhatsApp/Gmail connection, or workflow behavior that is not in that catalog, do not invent it. Reply with exactly "Workflow feature is not available, try another thing." in English, or "Fitur alur kerja belum tersedia, coba hal lain." in Indonesian, and end with {"plan":"unavailable"}.',
    'Do not emit {"plan":"unavailable"} for buyer market segment, main channel, subchannel, product, offer, or sales form requests. Those use Fill form fields, not the workflow canvas.',
    'WORKFLOW NAME, DESCRIPTION, AND INPUTS:',
    'A rename, a description, or a filled input is a workflow edit. If the steps stay the same, set plan to null and set name, description, and updates.',
    'name is the workflow title they asked for, kept short. description is one or two sentences about what this workflow does for their business. Write it yourself when they ask for a description and do not supply the words.',
    'updates fill inputs that already exist on a step. Use the catalog type, for example cart_winback, cart_idle, or app_email. config may include buyers (store names), products (product names), messageTemplate, channel, messageCategory, hours, replenishQty, offerId, and email.',
    'When they give a Gmail address, put that exact address on the app_email step as config.email. That fills the business Gmail field and marks the app connected. Do not leave the Gmail address empty after they named one.',
    'messageTemplate is the message a buyer or the team will actually receive. Write it for this request, specific and ready to send, in the reply language. Do not use a placeholder like [name] unless they asked for one. No em dashes.',
    'Pick buyers and products only from the account list in the user message. Use the store name. If the name is not in that list, leave buyers empty. Never invent an id.',
    'Win-back and promo messages use channel whatsapp and messageCategory MARKETING unless they asked for email or both.',
    'Allowed inputs:',
    workflowInputGuide(),
    'If they are not asking to build, rename, describe, or fill a workflow, end with {"plan":null}. A greeting, an analysis question, order help, buyer help, or product help is not a workflow edit.',
    ...(LAKU_AI_CREATE_ENABLED
      ? [
    'CREATE A PROSPECT FROM A DESCRIPTION (fill form only — do not save):',
    'When the user asks to create, add, or save a prospect/buyer and gives concrete details (name and/or store, phone, address, optional business type / market segment), end with BOTH {"plan":null} AND a createProspect object in one JSON blob, for example:',
    '{"plan":null,"createProspect":{"name":"Yohan","storeName":"Yohan","phone":"+65 86548867","address":"Hillview Terrace 21, 669232","businessType":"Retailer GT"}}',
    'Required: name (or owner), phone, address. Optional: storeName (defaults to name), businessType (market segment label such as Retailer GT — free text), email, region, notes, customerNumber.',
    'Do NOT invent missing phone or address. If those are missing, ask for them and do not emit createProspect yet.',
    'After createProspect, the server only prepares Fill form fields. Nothing is saved until the user opens the buyer form and clicks Save. Confirm the proposed fields in plain language. Do not invent or quote a buyer ID. Do not say the prospect was already saved.',
    'EDIT AN EXISTING BUYER (fill form only — do not save):',
    'When the user asks to change an existing buyer, such as their market segment or subchannel, emit nothing extra and do not ask for the phone or address. Those are already on the buyer. The server finds the buyer and prepares Fill form fields.',
    'Name the buyer by store or owner, and name the new segment or subchannel with their words, for example Retail GT. Do not invent a segment or subchannel that is not already in their market segment list.',
    'Follow-ups in that same buyer edit, including "add the subchannel" or "Retail GT please", stay on that buyer fill. Do not treat subchannel or channel as a workflow.',
    'BUYER PROSPECTING VIA CLIENTS (Google Places — list only):',
    'When the user asks to find, search, list, or get more retailers/outlets/warung/minimarket/restaurants near a place or matching a buyer persona (without giving one specific person to save), end with BOTH {"plan":null} AND a placesSearch object in one JSON blob, for example:',
    '{"plan":null,"placesSearch":{"buyerType":"minimarket","region":"Bandung","notes":"dekat sekolah","create":false,"pageSize":15}}',
    'buyerType must be one of: warung, kiosk, minimarket, restaurant, hotel, canteen, other.',
    'Use region and notes from their criteria. Always set create false for list/search/find requests. Do not auto-save Places results; those stay suggestions with Fill form buttons.',
    'Emit placesSearch on EVERY such list/search request, including follow-ups like another city or buyer type. Do not invent outlet names yourself; the server runs Google Places.',
    'Only skip placesSearch for general how-to questions about prospecting with no search request.',
    'If the user both describes one person to create AND asks to search Places, prefer createProspect for the named person; use placesSearch only for the search part.',
    'There is no separate Sales Prospect module. Prospecting is done in Clients (buyers with Prospect status).',
    'CREATE A PRODUCT (fill form only — do not save):',
    'When the user asks to create or add a catalog product, look the product up and prefill the form. If they do not know the description, brand, category, item category, or variants, fill those from public product information. Do not ask them to type those fields.',
    'A value they already gave wins. Their variant names win, including a variant that is not on the public list. Do not replace a variant list they typed.',
    'If they explicitly say to leave a field blank, leave that field blank. "I don\'t know" means prefill it, not leave it blank.',
    'Supplier is not created from the product form. Put a supplier name only when it is already one of this distributor\'s suppliers. If none matches, leave supplier as an empty string. Do not invent a new supplier.',
    'Do not invent their SKU, purchase price, selling price, MOQ, stock, or low-stock threshold. Leave those empty unless they gave the numbers or explicitly asked you to suggest them.',
    'Set halalCertified or bpomApproved only when a public source clearly says so.',
    'productType must be one of these category labels, or empty: ' + getAvailableCategories().map((category) => category.value).join('; ') + '.',
    'status stays Draft unless they explicitly ask to publish. sellingPriceUnit and purchasePriceUnit are Pieces, Boxes, or Cartons.',
    'If they have not given a product name, ask for the name only. Do not emit createProduct.',
    'Once you have a name, emit createProduct on that turn with the public details filled. Do not wait for them to supply a description or supplier.',
    'Follow-up messages that add or change prices, stock, cartons, boxes, MOQ, or segment pricing are still a product fill. Emit createProduct again on that turn with the updated product. Do not answer with only a written summary.',
    'If they started giving a price or stock figure and the number is unfinished, ask once for that number. If they do not have it, leave it empty and still emit the form.',
    'When you emit, set ready true and include {"plan":null,"createProduct":{...}} in one JSON blob. Example:',
    '{"plan":null,"createProduct":{"ready":true,"name":"Indomie Goreng","productType":"Food & Beverages","brand":"Indofood","supplier":"","itemCategory":"Indomie","description":"Instant fried noodles from Indofood.","variants":[{"variantType":"Flavor","options":["Original","Spicy"]}],"stockLevels":[{"name":"Cartons","piecesPerUnit":"15"}],"combinations":[{"attributes":{"Flavor":"Original"},"sku":"","purchasePrice":"","sellingPrice":"","segmentPrices":{"Retail GT":"9000","Retail MT":"9500"},"moq":"","stockQuantity":"2000","lowStockThreshold":""}],"status":"Draft"}}',
    'stockLevels are packages besides pieces. piecesPerUnit is how many pieces one package holds. Only include a package the user named, with the number they gave.',
    'segmentPrices is the selling price for each market segment they named. Leave sellingPrice empty when every price belongs to a segment. Leave moq empty when they say there is no MOQ. stockQuantity is the piece quantity they gave.',
    'Do not invent SKU, purchase price, a default selling price, stock, or a segment they did not name.',
    'After createProduct, the server only prepares Fill form fields. Nothing is saved until they click Save. Do not invent a product id. The server clears supplier unless that name already exists for this distributor.',
    'EDIT AN EXISTING PRODUCT (fill form only — do not save):',
    'When the user asks to edit, update, or change a product already in the catalog, emit createProduct with the product name they mean and only the fields they want to change.',
    'The server searches the catalog and opens that product. Do not describe a second copy. If several names could match, ask which one and do not emit createProduct.',
    'A published product still gets Fill form fields. Tell them to unpublish it first, then fill the form and save.',
    'CREATE AN OFFER (fill form only — do not save):',
    'When the user asks to create an offer, discount, or client rate, fill the offer form. Do not save it.',
    'Fields: offerName (a short name the distributor can ask for later), productNames (names of products already in their catalog), variantNames (optional, their words), buyerStoreName, discountType (percentage, fixed_amount, buy_x_get_y, or both), discountValue, buyQuantity, freeQuantity, promotionApplyMode (after_moq or from_zero), startDate and endDate as YYYY-MM-DD, unlimitedEnd, status (draft unless they ask to activate), notes.',
    'Do not invent a discount value, buy quantity, or free quantity. Do not invent a product that is not in the account context.',
    'Same incomplete rule as products: ask again for a field they started but did not finish. If they do not have it, leave it empty and do not ask again.',
    'Do not emit createOffer on a bare "create an offer" message. Ask once which product and what discount they have. Emit when they give at least one concrete detail or tell you to skip.',
    'When you emit, set ready true: {"plan":null,"createOffer":{"ready":true,"offerName":"Indomie 4 percent","productNames":["Indomie Goreng"],"variantNames":[],"buyerStoreName":"","discountType":"both","discountValue":"4","buyQuantity":"2","freeQuantity":"1","promotionApplyMode":"after_moq","startDate":"","endDate":"","unlimitedEnd":true,"status":"draft","notes":""}}',
    'A percentage together with buy X get Y is discountType both. Set discountValue, buyQuantity, and freeQuantity. Do not leave Buy X Get Y only in the notes.',
    'Rp700 off, or any amount without a percent sign, is discountType fixed_amount. Do not put an amount above 100 into a percentage.',
    'After createOffer, the server only prepares Fill form fields. Nothing is saved until they save the offer.',
    'EDIT AN EXISTING OFFER (fill form only — do not save):',
    'When the user asks to edit a specific offer or client rate, emit createOffer with offerName when they gave one, plus the product, the buyer, and the fields to change.',
    'The server finds that offer and opens it. Do not create a second offer. If several offers could match, ask which product and buyer, and do not emit createOffer.',
    'CREATE OR UPDATE A SALES AGENT (fill form only — do not save):',
    'When the user asks to create, add, or update a sales agent and a name is known, end with {"plan":null,"createSalesAgent":{"ready":true,"name":"Andi Pratama","username":"andipratama","email":"","phone":"","role":"Sales Manager","status":"active","territory":"Jakarta","sex":"","bio":""}}.',
    'Use only details they gave. username may be a short lowercase form of the name when they did not give one. Never invent a password, email, or phone. status is active or inactive. sex is Male, Female, Other, Prefer not to say, or empty.',
    'If they have not given a name, ask for the name only. Do not emit createSalesAgent.',
    'Follow-up messages in that same create or update are still a sales-agent fill. Emit createSalesAgent again on that turn, including "yes, fill the form" and any new email, role, territory, username, phone, password, client, product, or target. Do not answer with only a written summary.',
    'Clients are buyers already on this account. Products are published catalog products. "All products except X" means every published product except the named ones. A target needs a month and an amount they gave. Never invent a client, product, password, email, phone, or target amount.',
    'After createSalesAgent, the server only prepares Fill form fields. Nothing is saved until they save the agent. Do not say the agent was created.',
    'CREATE A SALES TEAM (fill form only — do not save):',
    'When the user asks to create or add a sales team, end with {"plan":null,"createSalesTeam":{"ready":true,"name":"Jakarta","memberNames":["Andi Pratama"]}}.',
    'name is the team or region name. memberNames are people they named, and only those people. Do not invent members. If the team name is missing, ask for it and do not emit createSalesTeam.',
    'After createSalesTeam, the server only prepares Fill form fields. Nothing is saved until they save the team. Do not say the team was created.',
      ]
      : []),
    'The JSON is removed before they see the reply. Do not mention it, tool calls, function calls, safety labels, or recipe ids.',
    'Name every step you keep, in order, in the reply: the trigger, then each app, Lakupak AI, action, condition, or end.',
    'When a current canvas is included, return the full plan after the edit. Keep every current step the user did not ask to remove.',
    'Do not claim a workflow is saved or active. The canvas shows the draft, then they save or activate it. Do not tell them to open Automations, click Create Workflow, or leave the page.',
    input.onCanvas
      ? 'The user is on the automation canvas now. The plan updates that canvas in place. Do not tell them to go somewhere else to edit it.'
      : '',
    AUTOMATION_RECIPES,
  ]
    .filter(Boolean)
    .join('\n\n');

  const history = (input.history ?? [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.content ?? '').trim())
    .slice(-12)
    .map((m) => ({
      role: m.role,
      content: String(m.content).trim().slice(0, 4000),
    }));

  const wantsRecords =
    input.onCanvas === true ||
    /workflow|automation|canvas|buyer|template|message|win-?back|alur|pembeli|pesan|deskripsi|description/i.test(message);
  const recordHints = wantsRecords ? await workflowRecordHints(input.userId) : '';

  const userContent = [
    `Reply language for THIS turn: ${locale === 'id' ? 'Indonesian' : 'English'} (detected from the latest user message; UI locale is ${uiLocale === 'id' ? 'Indonesian' : 'English'}).`,
    'If the user switches language mid-chat, answer in the new language on this turn.',
    '',
    'Distributor account + app context (JSON):',
    accountContext,
    recordHints ? `\nRecords you may select:\n${recordHints}` : '',
    '',
    intent.kind === 'analysis' || intent.kind === 'general'
      ? `Analysis focus for this turn: ${analysisFocusForMessage(message).join(', ')}. Prefer those sections of the account context. Lead with a verdict, cite figures, compare 7d vs 30d when useful, then give concrete next actions.`
      : '',
    'Documentation context (JSON):',
    JSON.stringify(documentation),
    '',
    input.canvas?.length ? `Current canvas steps (JSON):\n${JSON.stringify(input.canvas)}` : '',
    LAKU_AI_CREATE_ENABLED && LAKU_AI_UPDATE_ENABLED
      ? `Detected intent for this turn: ${intent.kind}. Create + Read + Update are on. Prefer Fill form fields for create/update intents; prefer numbers from account context for analysis. Same chat may switch modules.`
      : LAKU_AI_CREATE_ENABLED && !LAKU_AI_UPDATE_ENABLED
        ? `Detected intent for this turn: ${intent.kind}. Create + analysis are on; Update is off. Prefer Fill form fields for create intents; refuse editing existing records; prefer numbers from account context for analysis.`
        : `Detected intent for this turn: ${intent.kind}. Product mode is analysis/read only — answer with account numbers and insights. Do not emit create* or placesSearch JSON.`,
    'User question:',
    message.slice(0, 4000),
  ].join('\n');

  try {
    const recentText = [...history.map((row) => row.content), message].join('\n');
    const lookupProduct =
      /\b(create|add|new|buat|tambah(?:kan)?|bikin)\b/i.test(recentText) &&
      /\b(product|produk|variant|varian)\b/i.test(recentText);
    input.onStatus?.(lookupProduct ? 'product_lookup' : 'model');
    const result = await chatWithOpenRouter({
      model: resolveLakuAgentProviderModel(undefined),
      messages: [
        { role: 'system', content: system },
        ...history,
        { role: 'user', content: userContent },
      ],
      temperature: 0.35,
      maxTokens: 6144,
      webSearch: lookupProduct,
    });
    const raw = String(result.content ?? '');
    const parsed = readAssistantWorkflow(raw);
    const unavailableCopy =
      locale === 'id'
        ? 'Fitur alur kerja belum tersedia, coba hal lain.'
        : 'Workflow feature is not available, try another thing.';
    const leaked = /<\|tool_call|safety\s*:/i.test(raw);
    const readableFallback =
      locale === 'id'
        ? 'Saya tidak menangkap itu. Coba lagi dengan langkah yang ada di kanvas.'
        : 'I did not catch that. Try again with a step from the canvas.';
    const settled = settleWorkflowPlan({
      message,
      plan: parsed.plan,
      recipeOnly: parsed.recipeOnly,
      canvas: input.canvas ?? null,
      unavailable: parsed.unavailable,
    });
    const hinted = workflowMetaFromMessage(message);
    const name = parsed.name || (input.onCanvas ? hinted.name : null);
    const canvasSteps = settled.plan ?? input.canvas ?? null;
    const description =
      parsed.description ||
      (input.onCanvas && hinted.wantsDescription && canvasSteps?.length
        ? fallbackWorkflowDescription(canvasSteps, locale)
        : null);
    const resolved =
      parsed.updates.length || input.onCanvas
        ? await resolveWorkflowInputs(input.userId, parsed.updates, {
            message,
            canvasTypes: (input.canvas ?? []).flatMap((step) => (step.kind === 'agent' ? [] : [step.type])),
          })
        : { updates: [], missing: [] };
    const canvasTypes = new Set(
      (input.canvas ?? []).flatMap((step) => (step.kind === 'agent' ? [] : [step.type])),
    );
    const planTypes = new Set(
      (settled.plan ?? []).flatMap((step) => (step.kind === 'agent' ? [] : [step.type])),
    );
    const updates = resolved.updates.filter((update) => {
      if (!input.onCanvas) return true;
      if (settled.plan && !settled.unchanged) return planTypes.has(update.type);
      return canvasTypes.has(update.type);
    });
    const skipped = resolved.updates
      .filter((update) => !updates.some((kept) => kept.type === update.type))
      .map((update) => catalogTypeLabel(update.type, locale));
    const asksMessage = /\b(message template|write a message|draft a message|tulis pesan|buat pesan|buatkan pesan)\b/i.test(
      message,
    );
    if (input.onCanvas && asksMessage && !updates.some((update) => String(update.config.messageTemplate ?? '').trim())) {
      const target = (input.canvas ?? []).find(
        (step) =>
          step.kind !== 'agent' && fieldsForCatalogType(step.type).some((field) => field.key === 'messageTemplate'),
      );
      if (target && target.kind !== 'agent') {
        const template = fallbackMessageTemplate(target.type, locale);
        if (template) {
          const existing = updates.find((update) => update.type === target.type);
          const config: Record<string, unknown> = { ...(existing?.config ?? {}), messageTemplate: template };
          if (target.type === 'cart_winback') {
            if (!config.channel) config.channel = 'whatsapp';
            if (!config.messageCategory) config.messageCategory = 'MARKETING';
          }
          if (existing) existing.config = config;
          else updates.push({ type: target.type, config });
        }
      }
    }
    const namedEmail = emailAddressInText(message);
    const gmailOnCanvas = planTypes.has('app_email') || canvasTypes.has('app_email');
    const existingEmail = updates.find((update) => update.type === 'app_email');
    if (namedEmail && gmailOnCanvas && !businessEmailAddress(existingEmail?.config.email)) {
      const config = { ...(existingEmail?.config ?? {}), email: namedEmail, connected: true };
      if (existingEmail) existingEmail.config = config;
      else updates.push({ type: 'app_email', config });
    }
    if (settled.plan) {
      for (const step of settled.plan) {
        if (step.kind === 'agent') continue;
        const update = updates.find((item) => item.type === step.type);
        if (update) step.config = { ...(step.config ?? {}), ...update.config };
      }
    }
    const hidePlan = Boolean(input.onCanvas && settled.unchanged);
    const plan = settled.plan && !hidePlan ? settled.plan : null;
    const hasEdit = Boolean(name || description || updates.length);
    const claimedUpdate = /updated the canvas|memperbarui kanvas|these steps:|langkah ini:/i.test(parsed.reply);
    const missedCanvasEdit =
      locale === 'id'
        ? 'Kanvas tidak berubah. Sebutkan langkah yang ada di pembangun alur kerja.'
        : 'The canvas did not change. Name a step the workflow builder already has.';
    let reply =
      settled.plan || hasEdit
        ? describeWorkflowEdit({
            locale,
            name,
            description,
            steps: settled.plan,
            stepMode: settled.plan
              ? input.onCanvas
                ? settled.unchanged
                  ? 'already'
                  : 'updated'
                : 'draft'
              : null,
            updates,
            missing: resolved.missing,
            skipped,
          })
        : input.onCanvas && claimedUpdate
          ? missedCanvasEdit
          : parsed.unavailable
            ? unavailableCopy
            : parsed.reply || (leaked ? readableFallback : '');

    const createProspectInput = LAKU_AI_CREATE_ENABLED ? parseCreateProspectFromAssistant(raw) : null;
    const placesCriteria = LAKU_AI_CREATE_ENABLED ? parsePlacesSearchFromAssistant(raw) : null;
    let prospectFill: ProspectFormFill | null = null;
    let prospectFills: ProspectFormFill[] = [];
    // Create / Places run in the sticky sidebar (and any non-canvas chat). Skip on the workflow canvas.
    if (LAKU_AI_CREATE_ENABLED && createProspectInput && !input.onCanvas) {
      input.onStatus?.('form');
      const created = await runCreateProspectFromAssistant(input.userId, locale, createProspectInput);
      prospectFill = created.prospectFill;
      prospectFills = created.prospectFills;
      const cleaned = stripCreateProspectJson(stripPlacesSearchJson(reply));
      reply = cleaned ? `${cleaned}\n\n${created.reply}` : created.reply;
    } else if (LAKU_AI_CREATE_ENABLED && placesCriteria && !input.onCanvas) {
      input.onStatus?.('places');
      const placesResult = await runPlacesProspecting(input.userId, {
        ...placesCriteria,
        // Listing/search never auto-saves. User saves from the prospect form.
        create: false,
        languageCode: locale,
      });
      prospectFill = placesResult.prospectFill;
      prospectFills = placesResult.prospectFills;
      const placesReply = formatPlacesProspectingReply(locale, placesResult);
      const cleaned = stripPlacesSearchJson(stripCreateProspectJson(reply));
      reply = cleaned ? `${cleaned}\n\n${placesReply}` : placesReply;
    } else {
      reply = stripSalesJson(
        stripCreateOfferJson(stripCreateProductJson(stripCreateProspectJson(stripPlacesSearchJson(reply)))),
      );
    }

    let productFill: ProductFormFill | null = null;
    let productFills: ProductFormFill[] = [];
    let offerFill: OfferFormFill | null = null;
    let offerFills: OfferFormFill[] = [];
    let salesAgentFill: SalesAgentFormFill | null = null;
    let salesAgentFills: SalesAgentFormFill[] = [];
    let salesTeamFill: SalesTeamFormFill | null = null;
    let salesTeamFills: SalesTeamFormFill[] = [];
    let supplierFill: SupplierFormFill | null = null;
    let supplierFills: SupplierFormFill[] = [];
    let campaignFill: CampaignFormFill | null = null;
    let campaignFills: CampaignFormFill[] = [];
    let orderFill: OrderFormFill | null = null;
    let orderFills: OrderFormFill[] = [];
    const historyRows = history.map((row) => ({ role: row.role, content: row.content }));
    const allowFormFills = LAKU_AI_CREATE_ENABLED && !input.onCanvas;
    const parsedProduct = allowFormFills ? parseCreateProductFromAssistant(raw) : null;
    // Update paths stay blocked until LAKU_AI_UPDATE_ENABLED.
    const buyerEdit =
      LAKU_AI_UPDATE_ENABLED && allowFormFills && messageEditsBuyer(message, historyRows);
    const offerEdit =
      LAKU_AI_UPDATE_ENABLED &&
      allowFormFills &&
      !buyerEdit &&
      (intent.kind === 'offer_rate_fill' || messageEditsOffer(message, historyRows));
    const salesTeamTurn = allowFormFills && messageCreatesSalesTeam(message);
    const salesAgentTurn =
      allowFormFills &&
      !salesTeamTurn &&
      (messageCreatesSalesAgent(message) || messageContinuesSalesAgent(message, historyRows));
    const productTurn =
      allowFormFills &&
      !buyerEdit &&
      !offerEdit &&
      !salesTeamTurn &&
      !salesAgentTurn &&
      !shouldRefuseUpdate('product_fill', message, historyRows) &&
      (intent.kind === 'product_fill' || Boolean(parsedProduct) || messageNeedsProductFill(message, historyRows));
    const describedOffer =
      allowFormFills &&
      !productTurn &&
      !salesTeamTurn &&
      !salesAgentTurn &&
      !shouldRefuseUpdate('offer_rate_fill', message, historyRows)
        ? parseCreateOfferFromAssistant(raw)
        : null;
    const userText = [...historyRows.filter((row) => row.role === 'user').map((row) => row.content), message].join('\n');
    if (buyerEdit) {
      input.onStatus?.('form');
      const edited = await runEditBuyerFromAssistant(input.userId, locale, message, historyRows);
      prospectFill = edited.prospectFill;
      prospectFills = edited.prospectFills;
      reply = edited.reply;
    } else if (salesTeamTurn) {
      const fill = resolveSalesTeamFill(raw, message);
      if (!fill) {
        reply = salesTeamNameReply(locale);
      } else {
        salesTeamFill = fill;
        salesTeamFills = [fill];
        reply = salesTeamFillReply(locale, fill);
      }
    } else if (salesAgentTurn) {
      const draft = resolveSalesAgentFillFromConversation(message, historyRows, raw);
      if (!draft) {
        reply = salesAgentNameReply(locale);
      } else {
        input.onStatus?.('form');
        const fill = await attachSalesAgentCatalog(input.userId, draft);
        salesAgentFill = fill;
        salesAgentFills = [fill];
        reply = salesAgentFillReply(locale, fill);
      }
    } else if (productTurn) {
      input.onStatus?.('product_lookup');
      const resolved = await resolveDescribedProduct(input.userId, locale, historyRows, message, parsedProduct);
      if (resolved?.kind === 'fill') {
        input.onStatus?.('form');
        const created = runCreateProductFromAssistant(locale, resolved.fill);
        productFill = created.productFill;
        productFills = created.productFills;
        reply = created.reply;
      } else if (resolved?.kind === 'edit-miss') {
        reply = editProductMissReply(locale, resolved.reason, resolved.choices);
      } else {
        reply = stripCreateProductJson(reply);
        if (!reply || /"createProduct"\s*:/.test(reply) || /\{\s*"plan"\s*:/.test(reply)) {
          reply =
            locale === 'id'
              ? 'Saya siap menyiapkan produk itu, tapi detailnya belum lengkap. Sebutkan nama produk dan variannya, lalu saya isi formulirnya.'
              : 'I can set that product up, but the details did not come through cleanly. Name the product and variants, and I will fill the form.';
        }
      }
    } else if (offerEdit) {
      input.onStatus?.('form');
      const located = await locateCatalogOffer(input.userId, message);
      if (!located.hit) {
        reply = editOfferMissReply(locale, located.choices.length ? 'many' : 'none', located.choices);
      } else {
        const created = await runCreateOfferFromAssistant(
          input.userId,
          locale,
          seedOfferDraft(null, located.hit),
          message,
        );
        offerFill = created.offerFill;
        offerFills = created.offerFills;
        reply = created.reply;
      }
    } else if (describedOffer) {
      if (offerFillNeedsFollowUp(message, historyRows)) {
        reply = offerFollowUpReply(locale);
      } else {
        input.onStatus?.('form');
        const created = await runCreateOfferFromAssistant(input.userId, locale, describedOffer, userText);
        offerFill = created.offerFill;
        offerFills = created.offerFills;
        reply = created.reply;
      }
    }

    reply = stripSalesJson(
      stripCreateOfferJson(stripCreateProductJson(stripCreateProspectJson(stripPlacesSearchJson(reply)))),
    );
    if (!reply || /"(createProduct|createProspect|createOffer|createSalesAgent|createSalesTeam|placesSearch)"\s*:/.test(reply)) {
      reply =
        locale === 'id'
          ? 'Saya tidak mendapat jawaban yang bisa ditampilkan. Coba ulangi permintaan Anda.'
          : 'I could not produce a visible reply. Please try your request again.';
    }
    const formFillReady = Boolean(
      prospectFill ||
        prospectFills.length ||
        productFill ||
        productFills.length ||
        offerFill ||
        offerFills.length ||
        salesAgentFill ||
        salesAgentFills.length ||
        salesTeamFill ||
        salesTeamFills.length ||
        supplierFill ||
        supplierFills.length ||
        campaignFill ||
        campaignFills.length ||
        orderFill ||
        orderFills.length ||
        buyerEdit ||
        productTurn ||
        offerEdit ||
        describedOffer ||
        salesAgentTurn ||
        salesTeamTurn,
    );
    return {
      ok: true,
      reply,
      model: result.model,
      recipeId: plan ? parsed.recipeId : null,
      plan,
      unavailable: !plan && !hasEdit && !formFillReady && parsed.unavailable,
      name,
      description,
      updates,
      prospectFill,
      prospectFills,
      productFill,
      productFills,
      offerFill,
      offerFills,
      salesAgentFill,
      salesAgentFills,
      salesTeamFill,
      salesTeamFills,
      supplierFill,
      supplierFills,
      campaignFill,
      campaignFills,
      orderFill,
      orderFills,
    };
  } catch (e) {
    const raw = e instanceof Error ? e.message : 'Upstream error';
    const timedOut = /timeout|aborted|AbortError/i.test(raw);
    const providerBusy =
      /provider returned error|overloaded|temporarily unavailable|rate.?limit|502|503/i.test(raw);
    const modelNotFound = /no endpoints found|model.*not found|does not exist/i.test(raw);
    console.error('[lakuAi] assistant upstream failure', raw);
    return {
      ok: false,
      code: 'upstream',
      error: timedOut
        ? locale === 'id'
          ? 'Lakupak AI kehabisan waktu. Coba lagi sebentar.'
          : 'Lakupak AI request timed out. Please try again.'
        : modelNotFound
          ? locale === 'id'
            ? `Model OpenRouter tidak tersedia. Perbarui OPENROUTER_MODEL di .env. (${raw})`
            : `OpenRouter model not available. Update OPENROUTER_MODEL in .env. (${raw})`
          : providerBusy
            ? locale === 'id'
              ? 'Lakupak AI sedang sibuk (penyedia model). Coba lagi sebentar.'
              : 'Lakupak AI is briefly unavailable (model provider). Please try again in a moment.'
            : locale === 'id'
              ? 'Lakupak AI belum bisa menyelesaikan permintaan. Coba lagi.'
              : 'Lakupak AI could not complete the request. Please try again.',
    };
  }
}
