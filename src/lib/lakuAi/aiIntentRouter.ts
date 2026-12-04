/**
 * Conservative AI intent preflight. Never executes mutations and never guesses
 * a create/update target from model prose. Module handlers remain authoritative.
 */
import { messageRequestsRecordDelete } from '@/lib/lakuAi/crudFormRules';

export type AiIntent = 'reject_delete' | 'analysis' | 'workflow' | 'buyer_update' | 'product' | 'offer' | 'sales' | 'general';

export function classifyAiIntent(message: string, onCanvas = false): AiIntent {
  if (messageRequestsRecordDelete(message)) return 'reject_delete';
  if (onCanvas) return 'workflow';
  const text = message.trim();
  if (!text) return 'general';
  if (/\b(workflow|automation|otomasi|alur kerja|canvas)\b/i.test(text)) return 'workflow';
  if (/\b(analy[sz]e|analysis|analisis|trend|tren|performance|performa|revenue|pendapatan|berapa|how many|compare|bandingkan|laporan)\b/i.test(text)) return 'analysis';
  if (/\b(buyer|pembeli|client|klien)\b/i.test(text) &&
      /\b(edit|update|change|set|ubah|ganti|perbarui|subchannel|sub.channel|segment|segmen)\b/i.test(text)) return 'buyer_update';
  if (/\b(product|produk|variant|varian)\b/i.test(text) &&
      /\b(create|add|edit|update|change|buat|tambah|ubah|ganti)\b/i.test(text)) return 'product';
  if (/\b(offer|penawaran|discount|diskon|promo)\b/i.test(text) &&
      /\b(create|add|edit|update|change|buat|tambah|ubah|ganti)\b/i.test(text)) return 'offer';
  if (/\b(sales agent|sales team|salesman|agen penjualan|tim penjualan)\b/i.test(text)) return 'sales';
  return 'general';
}
