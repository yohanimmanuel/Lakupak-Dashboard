export type SalesAgentClientPick = {
  buyerId: string;
  storeName: string;
  owner: string;
};

export type SalesAgentProductPick = {
  productId: string;
  productDbId: number;
  name: string;
  variantScope: 'entire' | 'specific';
  variantOptionIds: number[];
};

export type SalesAgentTargetPick = {
  period: string;
  goal: number;
};

export type SalesAgentFormFill = {
  name: string;
  username: string;
  /** Only when the user typed one. Never generated. */
  password: string;
  email: string;
  phone: string;
  role: string;
  status: 'active' | 'inactive' | '';
  territory: string;
  sex: string;
  bio: string;
  /** Names the user asked to assign. Resolved against this distributor's buyers. */
  clientNames: string[];
  /** all = every published product, named = only productNames, none = leave products alone. */
  productMode: 'all' | 'named' | 'none';
  productNames: string[];
  excludedProductNames: string[];
  clients: SalesAgentClientPick[];
  products: SalesAgentProductPick[];
  targets: SalesAgentTargetPick[];
  unmatchedClients: string[];
  unmatchedProducts: string[];
  /** Which wizard tab the Fill button should open. */
  openTab: 'profile' | 'products' | 'clients' | 'report' | '';
};

export type SalesTeamFormFill = {
  name: string;
  memberNames: string[];
};

const SALES_AGENTS_MARK = '<!--laku-sales-agents:';
const SALES_AGENTS_STRIP = /\n*<!--laku-sales-agents:[\s\S]*?-->\s*/g;
const SALES_TEAMS_MARK = '<!--laku-sales-teams:';
const SALES_TEAMS_STRIP = /\n*<!--laku-sales-teams:[\s\S]*?-->\s*/g;

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function stringList(value: unknown, maxItems = 40): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => clip(item, 120)).filter(Boolean).slice(0, maxItems);
}

function clientList(value: unknown): SalesAgentClientPick[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const row = item as Record<string, unknown>;
      const buyerId = clip(row.buyerId, 64);
      if (!buyerId) return null;
      return {
        buyerId,
        storeName: clip(row.storeName, 160),
        owner: clip(row.owner, 160),
      };
    })
    .filter((item): item is SalesAgentClientPick => Boolean(item))
    .slice(0, 40);
}

function productList(value: unknown): SalesAgentProductPick[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const row = item as Record<string, unknown>;
      const productId = clip(row.productId, 64);
      const productDbId = Number(row.productDbId);
      const name = clip(row.name, 160);
      if (!productId || !Number.isFinite(productDbId) || !name) return null;
      const scope = row.variantScope === 'specific' ? 'specific' : 'entire';
      const variantOptionIds = Array.isArray(row.variantOptionIds)
        ? row.variantOptionIds.map((id) => Number(id)).filter((id) => Number.isFinite(id)).slice(0, 40)
        : [];
      return {
        productId,
        productDbId,
        name,
        variantScope: scope as SalesAgentProductPick['variantScope'],
        variantOptionIds: scope === 'entire' ? [] : variantOptionIds,
      };
    })
    .filter((item): item is SalesAgentProductPick => Boolean(item))
    .slice(0, 1000);
}

function targetList(value: unknown): SalesAgentTargetPick[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const row = item as Record<string, unknown>;
      const period = clip(row.period, 40);
      const goal = Number(row.goal);
      if (!period || !Number.isFinite(goal) || goal <= 0) return null;
      return { period, goal: Math.round(goal) };
    })
    .filter((item): item is SalesAgentTargetPick => Boolean(item))
    .slice(0, 12);
}

function suggestUsername(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return base.slice(0, 24);
}

export function sanitizeSalesAgentFill(value: Partial<SalesAgentFormFill> | null | undefined): SalesAgentFormFill | null {
  if (!value) return null;
  const name = clip(value.name, 120);
  if (!name) return null;
  const statusRaw = clip(value.status, 20).toLowerCase();
  const status: SalesAgentFormFill['status'] =
    statusRaw === 'inactive' ? 'inactive' : statusRaw === 'active' ? 'active' : '';
  const sexRaw = clip(value.sex, 40);
  const allowedSex = ['Male', 'Female', 'Other', 'Prefer not to say'];
  const sex = allowedSex.includes(sexRaw) ? sexRaw : '';
  const productMode = value.productMode === 'all' || value.productMode === 'named' ? value.productMode : 'none';
  return {
    name,
    username: clip(value.username, 64) || suggestUsername(name),
    password: clip(value.password, 128),
    email: clip(value.email, 120),
    phone: clip(value.phone, 32),
    role: clip(value.role, 80),
    status,
    territory: clip(value.territory, 120),
    sex,
    bio: clip(value.bio, 500),
    clientNames: stringList(value.clientNames),
    productMode,
    productNames: stringList(value.productNames),
    excludedProductNames: stringList(value.excludedProductNames),
    clients: clientList(value.clients),
    products: productList(value.products),
    targets: targetList(value.targets),
    unmatchedClients: stringList(value.unmatchedClients),
    unmatchedProducts: stringList(value.unmatchedProducts),
    openTab: value.openTab === 'products' || value.openTab === 'clients' || value.openTab === 'report' || value.openTab === 'profile'
      ? value.openTab
      : '',
  };
}

export function sanitizeSalesTeamFill(value: Partial<SalesTeamFormFill> | null | undefined): SalesTeamFormFill | null {
  if (!value) return null;
  const name = clip(value.name, 120);
  if (!name) return null;
  const memberNames = Array.isArray(value.memberNames)
    ? value.memberNames.map((row) => clip(row, 120)).filter(Boolean).slice(0, 30)
    : [];
  return { name, memberNames };
}

export function embedSalesAgentFillsInReply(text: string, fills: SalesAgentFormFill[]): string {
  const visible = text.replace(SALES_AGENTS_STRIP, '').trim();
  const clean = fills.map((row) => sanitizeSalesAgentFill(row)).filter((row): row is SalesAgentFormFill => Boolean(row)).slice(0, 4);
  if (!clean.length) return visible;
  return `${visible}\n\n${SALES_AGENTS_MARK}${JSON.stringify(clean)}-->`;
}

export function embedSalesTeamFillsInReply(text: string, fills: SalesTeamFormFill[]): string {
  const visible = text.replace(SALES_TEAMS_STRIP, '').trim();
  const clean = fills.map((row) => sanitizeSalesTeamFill(row)).filter((row): row is SalesTeamFormFill => Boolean(row)).slice(0, 4);
  if (!clean.length) return visible;
  return `${visible}\n\n${SALES_TEAMS_MARK}${JSON.stringify(clean)}-->`;
}

export function extractSalesAgentFillsFromReply(text: string): {
  text: string;
  salesAgentFills: SalesAgentFormFill[];
} {
  const match = text.match(/<!--laku-sales-agents:([\s\S]*?)-->/);
  const visible = text.replace(SALES_AGENTS_STRIP, '').trim();
  if (!match) return { text: visible, salesAgentFills: [] };
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    if (!Array.isArray(parsed)) return { text: visible, salesAgentFills: [] };
    const salesAgentFills = parsed
      .map((row) => sanitizeSalesAgentFill(row as Partial<SalesAgentFormFill>))
      .filter((row): row is SalesAgentFormFill => Boolean(row))
      .slice(0, 4);
    return { text: visible, salesAgentFills };
  } catch {
    return { text: visible, salesAgentFills: [] };
  }
}

export function extractSalesTeamFillsFromReply(text: string): {
  text: string;
  salesTeamFills: SalesTeamFormFill[];
} {
  const match = text.match(/<!--laku-sales-teams:([\s\S]*?)-->/);
  const visible = text.replace(SALES_TEAMS_STRIP, '').trim();
  if (!match) return { text: visible, salesTeamFills: [] };
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    if (!Array.isArray(parsed)) return { text: visible, salesTeamFills: [] };
    const salesTeamFills = parsed
      .map((row) => sanitizeSalesTeamFill(row as Partial<SalesTeamFormFill>))
      .filter((row): row is SalesTeamFormFill => Boolean(row))
      .slice(0, 4);
    return { text: visible, salesTeamFills };
  } catch {
    return { text: visible, salesTeamFills: [] };
  }
}
