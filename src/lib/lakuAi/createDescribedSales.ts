import {
  embedSalesAgentFillsInReply,
  embedSalesTeamFillsInReply,
  sanitizeSalesAgentFill,
  sanitizeSalesTeamFill,
  type SalesAgentFormFill,
  type SalesTeamFormFill,
} from '@/lib/lakuAi/salesFormFill';

function jsonObjectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\') {
        escape = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function clip(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function grab(text: string, pattern: RegExp, max = 120): string {
  const match = text.match(pattern);
  return clip(match?.[1] ?? '', max);
}

function sexValue(raw: string): string {
  const value = raw.toLowerCase();
  if (/^(male|pria|laki)/.test(value)) return 'Male';
  if (/^(female|wanita|perempuan)/.test(value)) return 'Female';
  if (/other|lain/.test(value)) return 'Other';
  if (/prefer|tidak ingin|rahasia/.test(value)) return 'Prefer not to say';
  return '';
}

function statusValue(raw: string): SalesAgentFormFill['status'] {
  const value = raw.toLowerCase();
  if (/inactive|nonaktif|tidak aktif|non-aktif/.test(value)) return 'inactive';
  if (/\b(active|aktif)\b/.test(value)) return 'active';
  return '';
}

function findJsonBlock(raw: string, key: 'createSalesAgent' | 'createSalesTeam'): unknown {
  const text = raw.replace(/\u2014|\u2013/g, '-');
  const needle = new RegExp(`"${key}"`);
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '{') continue;
    const end = jsonObjectEnd(text, index);
    if (end < 0) continue;
    const slice = text.slice(index, end);
    if (!needle.test(slice)) continue;
    try {
      const parsed = JSON.parse(slice) as Record<string, unknown>;
      if (parsed[key]) return parsed[key];
    } catch {
      // keep scanning
    }
    index = end - 1;
  }
  return null;
}

export function stripSalesJson(reply: string): string {
  let text = reply;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '{') continue;
    const end = jsonObjectEnd(text, index);
    if (end < 0) continue;
    const slice = text.slice(index, end);
    if (!/"createSalesAgent"|"createSalesTeam"/.test(slice)) continue;
    text = `${text.slice(0, index)}${text.slice(end)}`;
    index -= 1;
  }
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function agentFromUnknown(value: unknown): Partial<SalesAgentFormFill> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  return {
    name: clip(row.name, 120),
    username: clip(row.username, 64),
    password: clip(row.password, 128),
    email: clip(row.email, 120),
    phone: clip(row.phone, 32),
    role: clip(row.role, 80),
    status: statusValue(clip(row.status, 20)),
    territory: clip(row.territory, 120),
    sex: sexValue(clip(row.sex ?? row.gender, 40)),
    bio: clip(row.bio, 500),
  };
}

function teamFromUnknown(value: unknown): Partial<SalesTeamFormFill> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const members = Array.isArray(row.memberNames) ? row.memberNames : [];
  return {
    name: clip(row.name, 120),
    memberNames: members.map((item) => clip(item, 120)).filter(Boolean),
  };
}

function cleanPhrase(value: string): string {
  return value
    .replace(/^(?:nya|adalah|is|at)\s*[:\-]?\s*/i, '')
    .replace(/^(?:ada\s+di|berada\s+di|di)\s+/i, '')
    .trim();
}

function lastGrab(text: string, pattern: RegExp, max = 120): string {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  let last = '';
  for (const match of text.matchAll(re)) {
    const value = clip(match[1] ?? match[0] ?? '', max);
    if (value) last = value;
  }
  return last;
}

function agentFromText(text: string, latest = false): Partial<SalesAgentFormFill> {
  const read = latest ? lastGrab : grab;
  const emails = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  const email = latest ? (emails.at(-1) ?? '') : (emails[0] ?? '');
  const phones = text.match(/(?:\+\d{1,3}[\s-]?)?(?:\d[\s-]?){8,14}\d/g) ?? [];
  const phone = latest ? (phones.at(-1) ?? '') : (phones[0] ?? '');
  const password = read(text, /(?:password|kata sandi)\s*[:=]?\s*(\S+)/i, 128);
  const username = read(text, /(?:username|nama pengguna)\s*[:=]?\s*(\S+)/i, 64);
  const role = cleanPhrase(read(text, /(?:peran(?:nya)?|jabatan|role)\s*[:=]?\s*([^,\n.]+)/i, 80));
  const territory = cleanPhrase(read(text, /(?:wilayah(?:nya)?|territory|area|region|lokasi)\s*[:=]?\s*([^,\n.]+)/i, 120));
  const sex = sexValue(read(text, /(?:jenis kelamin|gender|sex)\s*[:=]?\s*([^,\n.]+)/i, 40));
  const status = statusValue(read(text, /(?:status)\s*[:=]?\s*([^,\n.]+)/i, 20));
  const bio = read(text, /(?:bio|tentang)\s*[:=]?\s*([^.\n]+)/i, 500);
  const name =
    read(text, /(?:bernama|dengan nama|named|called)\s+([^,\n.]{2,80})/i) ||
    read(text, /agen penjualan untuk\s+([^,\n.]{2,80})/i) ||
    read(text, /(?:untuk|for)\s+agen penjualan\s+([^,\n.]{2,80})/i) ||
    read(text, /(?:nama agen|agent name|nama)\s*[:=]\s*([^,\n.]{2,80})/i);
  return { name, username, password, email, phone, role, territory, sex, status, bio };
}

function memberNamesFromText(text: string): string[] {
  const withoutName = text.replace(
    /(?:bernama|dengan nama|named|called)\s+[^,\n.]+?(?=\s+(?:dengan|with|anggota|members|beranggotakan)\b|[,.]|$)/gi,
    ' ',
  );
  const listed =
    withoutName.match(/(?:anggota|members?|beranggotakan|terdiri dari|dengan(?:\s+anggota)?)\s+([^.\n]+)/i)?.[1] ?? '';
  if (!listed.trim()) return [];
  return listed
    .split(/[,;/]|\bdan\b|\band\b/i)
    .map((part) => clip(part, 120))
    .filter((part) => part.length > 1 && !/^(saja|aja|only)$/i.test(part))
    .slice(0, 30);
}

function teamFromText(text: string): Partial<SalesTeamFormFill> {
  const explicit = grab(
    text,
    /(?:bernama|dengan nama|named|called)\s+([^,\n.]+?)(?=\s+(?:dengan|with|anggota|members|beranggotakan)\b|[,.]|$)/i,
  );
  const titled = text.match(
    /\b(?:sales\s+team|tim(?:\s+(?:penjualan|sales))?)\s+([^,\n]+?)(?=\s+(?:dengan|with|anggota|members|beranggotakan|named|called)\b|$)/i,
  );
  const rawName = explicit || clip(titled?.[1] ?? '', 120).replace(/^(baru|new)\s+/i, '');
  const name = /^(penjualan|sales|baru|new)$/i.test(rawName) ? '' : rawName;
  return { name, memberNames: memberNamesFromText(text) };
}

function prefer(primary: string | undefined, fallback: string | undefined): string {
  const first = clip(primary, 500);
  return first || clip(fallback, 500);
}

const CREATE_VERB = /\b(buat(?:kan)?|bikin|tambah(?:kan)?|create|add|new|baru)\b/i;

export function messageCreatesSalesAgent(text: string): boolean {
  if (messageCreatesSalesTeam(text)) return false;
  const namedSales = /\bsales\b/i.test(text) && /\b(bernama|dengan nama|named|called)\b/i.test(text);
  const agent = /\b(sales\s*agent|agen\s+penjualan|salesman|tenaga\s+penjualan)\b/i.test(text);
  return (agent || namedSales) && CREATE_VERB.test(text);
}

export function messageEditsSalesAgent(text: string): boolean {
  return /\b(ubah|update|perbarui|edit|ganti|isi(?:kan)?)\b/i.test(text)
    && /\b(sales\s*agent|agen\s+penjualan|salesman|tenaga\s+penjualan|agen)\b/i.test(text);
}

function historyMentionsSalesAgent(history: Array<{ role: string; content: string }>): boolean {
  return history.some(
    (row) =>
      /\b(sales\s*agent|agen penjualan|salesman|tenaga penjualan)\b/i.test(row.content) ||
      /\bsales\s+bernama\b/i.test(row.content) ||
      /Formulir agen penjualan/i.test(row.content),
  );
}

function messageLeavesSalesAgent(message: string): boolean {
  if (messageCreatesSalesAgent(message)) return false;
  if (messageCreatesSalesTeam(message) && !/\b(sales\s*agent|agen penjualan)\b/i.test(message)) return true;
  const createsSomethingElse =
    CREATE_VERB.test(message) &&
    /\b(produk|product|penawaran|offer|pembeli|buyer|prospek)\b/i.test(message) &&
    !/\b(sales|agen|klien|client)\b/i.test(message);
  const asksOrders = /\b(berapa|lihat|show|list)\b/i.test(message) && /\b(pesanan|order)\b/i.test(message);
  const workflow = /\b(workflow|otomasi|automation)\b/i.test(message);
  return createsSomethingElse || asksOrders || workflow;
}

/** Every later turn in a sales-agent create or update still needs the Fill form fields button. */
export function messageContinuesSalesAgent(
  message: string,
  history: Array<{ role: string; content: string }>,
): boolean {
  if (messageCreatesSalesAgent(message) || messageEditsSalesAgent(message)) return true;
  if (!historyMentionsSalesAgent(history) || messageLeavesSalesAgent(message)) return false;
  return message.trim().length > 0;
}

export function messageCreatesSalesTeam(text: string): boolean {
  const create = CREATE_VERB.test(text);
  if (!create) return false;
  if (/\b(sales\s*team|tim\s+penjualan|tim\s+sales)\b/i.test(text)) return true;
  return /\btim\b/i.test(text) && /\b(penjualan|sales|agen)\b/i.test(text);
}

const MONTHS: Array<{ canonical: string; names: string[] }> = [
  { canonical: 'January', names: ['january', 'januari'] },
  { canonical: 'February', names: ['february', 'februari'] },
  { canonical: 'March', names: ['march', 'maret'] },
  { canonical: 'April', names: ['april'] },
  { canonical: 'May', names: ['may', 'mei'] },
  { canonical: 'June', names: ['june', 'juni'] },
  { canonical: 'July', names: ['july', 'juli'] },
  { canonical: 'August', names: ['august', 'agustus'] },
  { canonical: 'September', names: ['september'] },
  { canonical: 'October', names: ['october', 'oktober'] },
  { canonical: 'November', names: ['november'] },
  { canonical: 'December', names: ['december', 'desember'] },
];

const MONTH_PATTERN = MONTHS.flatMap((month) => month.names).join('|');

function splitNames(value: string): string[] {
  return value
    .split(/[,;/]|\bdan\b|\band\b|\bor\b|\batau\b/i)
    .map((part) =>
      clip(part, 80)
        .replace(/^(?:produk|product|klien|client|buyer|toko|yang|ada|di|lakupak|ini|itu|saja|aja|only)\s+/i, '')
        .replace(/\s+(?:produk|product|saja|aja|only)$/i, '')
        .trim(),
    )
    .filter((part) => part.length > 1 && !/^(yang|ada|di|lakupak|ini|itu|produk|product|semua|seluruh|all)$/i.test(part));
}

function moneyAmount(raw: string): number {
  const text = raw.toLowerCase().replace(/rp\.?/g, '').trim();
  const unit = text.match(/\b(juta|jt|ribu|rb|million|thousand)\b/);
  const digits = text.match(/\d[\d.,]*/)?.[0] ?? '';
  if (!digits) return 0;
  const multiplier = unit ? (/juta|jt|million/.test(unit[1]) ? 1_000_000 : 1_000) : 1;
  let amount = 0;
  if (unit && /^\d+[.,]\d{1,2}$/.test(digits)) amount = Number(digits.replace(',', '.'));
  else if (/^\d{1,3}(\.\d{3})+$/.test(digits)) amount = Number(digits.replace(/\./g, ''));
  else if (/^\d{1,3}(,\d{3})+$/.test(digits)) amount = Number(digits.replace(/,/g, ''));
  else amount = Number(digits.replace(/[.,]/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.round(amount * multiplier);
}

function canonicalMonth(token: string): string {
  const folded = token.trim().toLowerCase();
  return MONTHS.find((month) => month.names.some((name) => folded.includes(name)))?.canonical ?? '';
}

function targetsFromText(text: string): SalesAgentFormFill['targets'] {
  const normalized = text.replace(/\btar+ge?t+s?\b/gi, 'target');
  const found: SalesAgentFormFill['targets'] = [];
  const hits = [...normalized.matchAll(new RegExp(`\\b(${MONTH_PATTERN})\\b`, 'gi'))];
  const amountPattern = /(?:senilai|sebesar|sejumlah|rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(juta|jt|ribu|rb|million|thousand)\b/i;
  for (let index = 0; index < hits.length; index += 1) {
    const hit = hits[index];
    const start = hit.index ?? 0;
    const next = hits[index + 1]?.index ?? Math.min(normalized.length, start + 80);
    const after = normalized.slice(start, next);
    const before = normalized.slice(Math.max(0, start - 40), start);
    const amountMatch = after.match(amountPattern) || before.match(amountPattern);
    if (!amountMatch) continue;
    const period = canonicalMonth(hit[1] ?? '');
    const goal = moneyAmount(`${amountMatch[1]} ${amountMatch[2]}`);
    if (!period || !goal || found.some((row) => row.period === period)) continue;
    found.push({ period, goal });
  }
  return found.slice(0, 12);
}

function openTabFor(message: string, assignment: ReturnType<typeof assignmentFromText>): SalesAgentFormFill['openTab'] {
  if (/\btar+ge?t+|sasaran\b/i.test(message) && assignment.targets.length) return 'report';
  if (/\b(produk|product)\b/i.test(message) && assignment.productMode !== 'none') return 'products';
  if (/\b(klien|client|buyer|pembeli)\b/i.test(message) && assignment.clientNames.length) return 'clients';
  return '';
}

function assignmentFromText(text: string): Pick<
  SalesAgentFormFill,
  'clientNames' | 'productMode' | 'productNames' | 'excludedProductNames' | 'targets'
> {
  const clientBlob =
    [...text.matchAll(/(?:klien|client|clients|buyer|pembeli)\s+(?:bernama\s+|yaitu\s+|adalah\s+|ada\s+)?([^.\n]+)/gi)]
      .map((match) => match[1] ?? '')
      .join(', ');
  const clientNames = [...new Set(splitNames(clientBlob))].slice(0, 20);
  const wantsAll = /\b(?:semua|seluruh|setiap|all)\s+(?:produk|products?)\b/i.test(text);
  const only = text.match(/\b(?:hanya|only|cuma)\s+(?:produk|products?\s+)?([^.\n]+)/i);
  const excluded = [...new Set(splitNames(lastGrab(text, /(?:kecuali|except|selain|tanpa|exclude)\s+([^.\n]+)/i, 200)))].slice(0, 20);
  let productMode: SalesAgentFormFill['productMode'] = 'none';
  let productNames: string[] = [];
  if (only && !wantsAll) {
    productMode = 'named';
    productNames = [...new Set(splitNames(only[1]))].slice(0, 40);
  } else if (wantsAll) {
    productMode = 'all';
  }
  return { clientNames, productMode, productNames, excludedProductNames: excluded, targets: targetsFromText(text) };
}

export function resolveSalesAgentFill(raw: string, message: string): SalesAgentFormFill | null {
  return resolveSalesAgentFillFromConversation(message, [], raw);
}

/** Keeps every field gathered so far, then applies the latest message. The button uses this fill. */
export function resolveSalesAgentFillFromConversation(
  message: string,
  history: Array<{ role: string; content: string }>,
  raw = '',
): SalesAgentFormFill | null {
  const transcript = [...history.map((row) => row.content), message, raw].filter(Boolean).join('\n');
  const fromJson = agentFromUnknown(findJsonBlock(raw, 'createSalesAgent'));
  const fromAll = agentFromText(transcript, true);
  const fromLatest = agentFromText(message);
  const assignment = assignmentFromText(transcript);
  return sanitizeSalesAgentFill({
    name: prefer(fromLatest.name, prefer(fromJson?.name, fromAll.name)),
    username: prefer(fromLatest.username, prefer(fromJson?.username, fromAll.username)),
    password: fromLatest.password || fromAll.password,
    email: prefer(fromLatest.email, prefer(fromJson?.email, fromAll.email)),
    phone: prefer(fromLatest.phone, prefer(fromJson?.phone, fromAll.phone)),
    role: prefer(fromLatest.role, prefer(fromJson?.role, fromAll.role)),
    status: (prefer(fromLatest.status, prefer(fromJson?.status, fromAll.status)) || '') as SalesAgentFormFill['status'],
    territory: prefer(fromLatest.territory, prefer(fromJson?.territory, fromAll.territory)),
    sex: prefer(fromLatest.sex, prefer(fromJson?.sex, fromAll.sex)),
    bio: prefer(fromLatest.bio, prefer(fromJson?.bio, fromAll.bio)),
    ...assignment,
    openTab: openTabFor(message, assignment),
  });
}

export function resolveSalesTeamFill(raw: string, message: string): SalesTeamFormFill | null {
  const fromJson = teamFromUnknown(findJsonBlock(raw, 'createSalesTeam'));
  const fromText = teamFromText(message);
  const jsonMembers = fromJson?.memberNames ?? [];
  const textMembers = fromText.memberNames ?? [];
  return sanitizeSalesTeamFill({
    name: prefer(fromJson?.name, fromText.name),
    memberNames: jsonMembers.length ? jsonMembers : textMembers,
  });
}

export function salesAgentFillReply(locale: 'en' | 'id', fill: SalesAgentFormFill): string {
  const clientLabel = fill.clients
    .map((client) => (client.storeName && client.owner ? `${client.storeName} (${client.owner})` : client.storeName || client.owner))
    .filter(Boolean)
    .join(', ');
  const excluded = fill.excludedProductNames.join(', ');
  const targetLabel = fill.targets
    .map((target) => `${target.period}: ${target.goal.toLocaleString('id-ID')}`)
    .join(', ');
  const details = [
    fill.role ? (locale === 'id' ? `Peran: ${fill.role}` : `Role: ${fill.role}`) : '',
    fill.territory ? (locale === 'id' ? `Wilayah: ${fill.territory}` : `Territory: ${fill.territory}`) : '',
    fill.email ? `Email: ${fill.email}` : '',
    fill.phone ? (locale === 'id' ? `Telepon: ${fill.phone}` : `Phone: ${fill.phone}`) : '',
    fill.username ? `Username: ${fill.username}` : '',
    clientLabel ? (locale === 'id' ? `Klien: ${clientLabel}` : `Clients: ${clientLabel}`) : '',
    fill.unmatchedClients.length
      ? locale === 'id'
        ? `Klien tidak ditemukan: ${fill.unmatchedClients.join(', ')}`
        : `Clients not found: ${fill.unmatchedClients.join(', ')}`
      : '',
    fill.products.length
      ? locale === 'id'
        ? `Produk: ${fill.products.length}${excluded ? `, kecuali ${excluded}` : ''}`
        : `Products: ${fill.products.length}${excluded ? `, except ${excluded}` : ''}`
      : '',
    fill.unmatchedProducts.length
      ? locale === 'id'
        ? `Produk tidak ditemukan: ${fill.unmatchedProducts.join(', ')}`
        : `Products not found: ${fill.unmatchedProducts.join(', ')}`
      : '',
    targetLabel ? (locale === 'id' ? `Target: ${targetLabel}` : `Targets: ${targetLabel}`) : '',
  ].filter(Boolean);
  const reply =
    locale === 'id'
      ? [
          `Formulir agen penjualan untuk ${fill.name} sudah siap.`,
          details.join('\n'),
          fill.password
            ? 'Password yang Anda ketik sudah masuk ke formulir.'
            : 'Password masih kosong. Isi password di formulir sebelum menyimpan.',
          'Tekan Isi kolom formulir. Belum ada yang disimpan.',
        ]
          .filter(Boolean)
          .join('\n')
      : [
          `The sales agent form for ${fill.name} is ready.`,
          details.join('\n'),
          fill.password
            ? 'The password you typed is on the form.'
            : 'The password is still empty. Set it on the form before you save.',
          'Press Fill form fields. Nothing has been saved.',
        ]
          .filter(Boolean)
          .join('\n');
  return embedSalesAgentFillsInReply(reply, [fill]);
}

export function salesTeamFillReply(locale: 'en' | 'id', fill: SalesTeamFormFill): string {
  const members = fill.memberNames.join(', ');
  const reply =
    locale === 'id'
      ? [
          `Formulir tim penjualan ${fill.name} sudah siap.`,
          members
            ? `Anggota yang akan dicentang jika sudah ada di daftar: ${members}.`
            : 'Pilih agen penjualan di formulir.',
          'Tekan Isi kolom formulir. Belum ada yang disimpan.',
        ].join('\n')
      : [
          `The sales team form for ${fill.name} is ready.`,
          members
            ? `These people are checked when they are already on your sales list: ${members}.`
            : 'Choose the sales agents on the form.',
          'Press Fill form fields. Nothing has been saved.',
        ].join('\n');
  return embedSalesTeamFillsInReply(reply, [fill]);
}

export function salesAgentNameReply(locale: 'en' | 'id'): string {
  return locale === 'id'
    ? 'Siapa nama agen penjualannya? Sebutkan juga peran, wilayah, email, atau telepon kalau sudah ada.'
    : "What is the sales agent's name? Add a role, territory, email, or phone if you have them.";
}

export function salesTeamNameReply(locale: 'en' | 'id'): string {
  return locale === 'id'
    ? 'Apa nama tim penjualannya, dan siapa anggotanya?'
    : 'What is the sales team name, and who are the members?';
}
