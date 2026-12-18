'use client';

import JSZip from 'jszip';
import type { Order } from '@/types/order';

export type LoadingRow = { sku: string; variant: string; unit: string; quantity: number; orders: number };
const eligible = new Set(['Pending', 'Confirmed', 'Packed']);
export const inDateRange = (order: Order, from: string, to: string) => {
  const date = new Date(order.orderDate);
  if (Number.isNaN(date.getTime())) return false;
  const day = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  return (!from || day >= from) && (!to || day <= to);
};
export function buildLoadingRows(orders: Order[], from: string, to: string): { rows: LoadingRow[]; orderCount: number; missingSkus: number } {
  const matched = orders.filter(o => eligible.has(o.orderStatus) && inDateRange(o, from, to));
  const result = new Map<string, LoadingRow>();
  let missingSkus = 0;
  for (const order of matched) {
    for (const item of order.orderItems ?? []) {
      const sku = String(item.productSkuSnapshot ?? '').trim();
      if (!sku) { missingSkus++; continue; }
      const variant = String(item.variantNameSnapshot ?? item.productNameSnapshot ?? item.productName ?? '');
      const unit = String(item.packageType ?? 'Pieces');
      const quantity = Number(item.packageQuantity ?? 0);
      if (!Number.isFinite(quantity) || quantity <= 0) continue;
      const key = JSON.stringify([sku, variant, unit]);
      const row = result.get(key) ?? { sku, variant, unit, quantity: 0, orders: 0 };
      row.quantity += quantity;
      row.orders++;
      result.set(key, row);
    }
  }
  return { rows: [...result.values()].sort((a,b) => a.sku.localeCompare(b.sku)), orderCount: matched.length, missingSkus };
}
const esc = (s: unknown) => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const xmlText = (s: unknown) => `<w:r><w:t xml:space="preserve">${esc(s)}</w:t></w:r>`;
const para = (s: unknown, center = false) => `<w:p>${center ? '<w:pPr><w:jc w:val="center"/></w:pPr>' : ''}${xmlText(s)}</w:p>`;
const cell = (s: unknown) => `<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>${para(s)}</w:tc>`;
const download = (blob: Blob, filename: string) => { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
export async function downloadLoadingDocx(company: string, from: string, to: string, rows: LoadingRow[], orderCount: number, missingSkus: number) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.folder('_rels')?.file('.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  const header = ['SKU','Variant / Item','Unit','Quantity','Order Lines'];
  const table = `<w:tbl><w:tblPr><w:tblBorders><w:bottom w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>${[header, ...rows.map(r => [r.sku,r.variant,r.unit,r.quantity,r.orders])].map(r => `<w:tr>${r.map(cell).join('')}</w:tr>`).join('')}</w:tbl>`;
  const note = `Loading preparation only. Verify SKU, quantities and package units before dispatch. ${missingSkus} line(s) without SKU excluded.`;
  const body = para(company, true) + para('ORDERED ITEMS - LOADING LIST', true) + para(`Order dates: ${from} to ${to} | ${orderCount} eligible orders`) + para('Aggregated SKU-level quantities for pending, confirmed and packed orders.') + table + para(note);
  zip.folder('word')?.file('document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`);
  download(await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `ordered-items-${from}-to-${to}.docx`);
}
const pdfSafe = (s: unknown) => String(s ?? '').normalize('NFKD').replace(/[^\x20-\x7e]/g,'?').replace(/[\\()]/g, '\\$&');
export function downloadLoadingPdf(company: string, from: string, to: string, rows: LoadingRow[], orderCount: number, missingSkus: number) {
  const pages: string[][] = [[]];
  const lines = [company.toUpperCase(), 'ORDERED ITEMS - LOADING LIST', `Order dates: ${from} to ${to} | ${orderCount} eligible orders`, 'SKU | Variant | Unit | Qty | Lines', ...rows.map(r => `${r.sku} | ${r.variant} | ${r.unit} | ${r.quantity} | ${r.orders}`), `Check quantities before dispatch. Missing SKU lines excluded: ${missingSkus}`];
  for (const line of lines) { if (pages[pages.length-1].length >= 46) pages.push([]); pages[pages.length-1].push(line); }
  const objects: string[] = ['','<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids: number[] = [];
  for (const page of pages) {
    const stream = 'BT /F1 10 Tf 45 790 Td 13 TL ' + page.map((line,i) => `${i ? 'T* ' : ''}(${pdfSafe(line).slice(0,105)}) Tj`).join(' ') + ' ET';
    const pageId = objects.length; const streamId = pageId + 1; kids.push(pageId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${streamId} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  objects[2] = `<< /Type /Pages /Kids [${kids.map(n=>n+' 0 R').join(' ')}] /Count ${kids.length} >>`;
  let output = '%PDF-1.4\n'; const offsets = [0];
  for (let i=1;i<objects.length;i++) { offsets[i] = output.length; output += `${i} 0 obj\n${objects[i]}\nendobj\n`; }
  const xref = output.length; output += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i=1;i<objects.length;i++) output += String(offsets[i]).padStart(10,'0')+' 00000 n \n';
  output += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  download(new Blob([output], { type:'application/pdf' }), `ordered-items-${from}-to-${to}.pdf`);
}
