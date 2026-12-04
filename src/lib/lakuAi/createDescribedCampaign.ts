import { prisma } from '@/lib/db';
import { sanitizeCampaignFill, type CampaignFormFill } from '@/lib/lakuAi/campaignFormFill';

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

function campaignFromText(text: string): Partial<CampaignFormFill> {
  const title =
    grab(text, /(?:bernama|dengan nama|named|called|title|judul)\s+[“"']?([^“"'\n,]{2,80})/i) ||
    grab(text, /(?:campaign|kampanye)\s+[“"']?([^“"'\n,]{2,80})/i);
  return {
    title,
    subtitle: grab(text, /(?:subtitle|subjudul|tagline)\s*[:=]?\s*([^.\n]+)/i),
    discountText:
      grab(text, /(?:discount|diskon)\s*[:=]?\s*([^,\n.]+)/i) ||
      grab(text, /(\d+\s*%|\d+\s*percent|rp\s*\d+)/i, 40),
    endDateText: grab(text, /(?:until|hingga|sampai|end(?:s)?|berakhir)\s*[:=]?\s*([^.\n]+)/i, 80),
    detailsBody: grab(text, /(?:details|detail|deskripsi|description)\s*[:=]?\s*([^.\n]+)/i, 500),
    isPublished: /\b(publish|tayang|aktifkan)\b/i.test(text),
  };
}

export function messageCreatesCampaign(text: string): boolean {
  return (
    /\b(buat(?:kan)?|bikin|tambah(?:kan)?|create|add|new)\b/i.test(text) &&
    /\b(campaign|kampanye|banner\s+promo|homepage\s+banner)\b/i.test(text)
  );
}

export function messageEditsCampaign(
  message: string,
  history: Array<{ role: string; content: string }> = [],
): boolean {
  if (/\b(edit|ubah|update|perbarui|change|ganti)\b/i.test(message) && /\b(campaign|kampanye)\b/i.test(message)) {
    return true;
  }
  // Starting another module in the same chat is not a campaign edit.
  if (
    /\b(buat(?:kan)?|bikin|tambah(?:kan)?|create|add|new)\b/i.test(message) &&
    /\b(offer|penawaran|product|produk|buyer|pembeli|supplier|pemasok|order|pesanan|agen|tim)\b/i.test(message) &&
    !/\b(campaign|kampanye)\b/i.test(message)
  ) {
    return false;
  }
  return (
    history.some(
      (row) => row.role === 'assistant' && /campaign form|formulir kampanye|<!--laku-campaigns:/i.test(row.content),
    ) && /\b(subtitle|subjudul|judul|title|diskon|discount|banner|deadline|batas|kampanye|campaign)\b/i.test(message)
  );
}

export function resolveCampaignFillFromConversation(
  message: string,
  history: Array<{ role: string; content: string }>,
): CampaignFormFill | null {
  const transcript = [...history.map((row) => row.content), message].join('\n');
  return sanitizeCampaignFill(campaignFromText(transcript));
}

export async function runCreateOrEditCampaignFromAssistant(
  distributorId: number,
  locale: 'en' | 'id',
  message: string,
  history: Array<{ role: string; content: string }>,
): Promise<{ reply: string; campaignFill: CampaignFormFill | null; campaignFills: CampaignFormFill[] }> {
  const draft = resolveCampaignFillFromConversation(message, history);
  if (!draft?.title) {
    const reply =
      locale === 'id'
        ? 'Apa judul kampanyenya? Boleh tambah subtitle, teks diskon, atau tanggal akhir.'
        : 'What is the campaign title? You can also add a subtitle, discount label, or end date.';
    return { reply, campaignFill: null, campaignFills: [] };
  }

  const editing = messageEditsCampaign(message, history) && !messageCreatesCampaign(message);
  if (editing) {
    const rows = await prisma.marketplaceHomeOffer.findMany({
      where: { userId: distributorId },
      select: { id: true, title: true, subtitle: true, discountText: true, endDateText: true, detailsBody: true, isPublished: true },
      take: 100,
      orderBy: { updatedAt: 'desc' },
    });
    const needle = draft.title.toLowerCase();
    const hits = rows.filter((row) => row.title.toLowerCase().includes(needle) || needle.includes(row.title.toLowerCase()));
    if (hits.length !== 1) {
      const choices = hits.slice(0, 5).map((row) => row.title).join('; ');
      const reply =
        locale === 'id'
          ? choices
            ? `Ada lebih dari satu kampanye yang cocok: ${choices}. Sebutkan judul lengkapnya.`
            : 'Saya tidak menemukan kampanye itu. Sebutkan judul lengkapnya.'
          : choices
            ? `More than one campaign matches: ${choices}. Use the full title.`
            : 'I could not find that campaign. Use the full title.';
      return { reply, campaignFill: null, campaignFills: [] };
    }
    const hit = hits[0];
    draft.existingCampaignId = hit.id;
    draft.subtitle = draft.subtitle || hit.subtitle || '';
    draft.discountText = draft.discountText || hit.discountText || '';
    draft.endDateText = draft.endDateText || hit.endDateText || '';
    draft.detailsBody = draft.detailsBody || hit.detailsBody || '';
  }

  const fill = sanitizeCampaignFill(draft);
  if (!fill) {
    return {
      reply: locale === 'id' ? 'Apa judul kampanyenya?' : 'What is the campaign title?',
      campaignFill: null,
      campaignFills: [],
    };
  }

  const lines =
    locale === 'id'
      ? [
          fill.existingCampaignId
            ? `Kampanye "${fill.title}" sudah ada. Perubahan siap diisi ke formulir.`
            : `Formulir kampanye "${fill.title}" sudah siap.`,
          fill.discountText ? `Diskon: ${fill.discountText}` : null,
          fill.subtitle ? `Subtitle: ${fill.subtitle}` : null,
          'Pilih Isi kolom formulir, lalu Simpan. Belum ada yang disimpan.',
        ]
      : [
          fill.existingCampaignId
            ? `Campaign "${fill.title}" already exists. The changes are ready for the form.`
            : `The campaign form for "${fill.title}" is ready.`,
          fill.discountText ? `Discount: ${fill.discountText}` : null,
          fill.subtitle ? `Subtitle: ${fill.subtitle}` : null,
          'Use Fill form fields, then Save. Nothing has been saved.',
        ];
  return {
    // Keep prose clean — fills travel as campaignFills / packed laku-ai markers, not HTML comments in chat.
    reply: lines.filter(Boolean).join('\n'),
    campaignFill: fill,
    campaignFills: [fill],
  };
}
