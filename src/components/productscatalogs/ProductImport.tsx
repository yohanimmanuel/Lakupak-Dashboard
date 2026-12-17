'use client';
import React, { useState } from 'react';
import {
  X,
  FileText,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { ProductImportRow, ProductImportResult } from '@/types/product';
import { useProductsTranslations } from '@/hooks/useProductsTranslations';
import ImportStartPanel, { getDuplicateImportMappingErrors } from '@/components/imports/ImportStartPanel';
import ImportSelectionCheckbox from '@/components/clientmanagement/ImportSelectionCheckbox';

const PREVIEW_PAGE_SIZE = 10;

type ProductImportProps = {
  open: boolean;
  onCloseAction: () => void;
  onImportAction: (data: ProductImportRow[]) => Promise<ProductImportResult>;
};

const productFields = [
  { key: 'Product Name', slug: 'productName' },
  { key: 'Description', slug: 'description' },
  { key: 'Product Type', slug: 'productType' },
  { key: 'Brand', slug: 'brand' },
  { key: 'Supplier', slug: 'supplier' },
  { key: 'Item Category', slug: 'itemCategory' },
];

const productSynonyms: { [key: string]: string[] } = {
  'Product Name': ['name', 'product name', 'nama produk', 'nama barang', 'title'],
  'Description': ['description', 'desc', 'deskripsi', 'detail', 'product description'],
  'Product Type': ['category', 'kategori', 'jenis', 'type', 'product type'],
  'Brand': ['brand', 'merek', 'brand name'],
  'Supplier': ['supplier', 'vendor', 'pemasok', 'supplier name'],
  'Item Category': [
    'item category',
    'kategori item',
    'catalog name',
    'nama katalog',
    'catalog',
  ],
};

function generateProductId() {
  return 'LKP-' + Math.floor(10000000 + Math.random() * 90000000).toString();
}

function isNonEmptyRow(row: Record<string, string>) {
  return Object.values(row).some((v) => String(v ?? '').trim() !== '');
}

export default function ProductImport({ open, onCloseAction, onImportAction }: ProductImportProps) {
  const { tImport } = useProductsTranslations();
  const [step, setStep] = useState<number>(0);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [error, setError] = useState<string>('');
  const [filename, setFilename] = useState<string>('');
  const [fileHeaders, setFileHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<{ [key: string]: string }>({});
  const [importing, setImporting] = useState(false);
  const [selectedRowIndices, setSelectedRowIndices] = useState<Set<number>>(new Set());
  const [previewPage, setPreviewPage] = useState(1);

  const getFieldLabel = (slug: string) => tImport(`productFields.${slug}` as Parameters<typeof tImport>[0]);

  function getAutomap(fileHeaders: string[]) {
    const nextMapping: { [key: string]: string } = {};
    productFields.forEach((f) => {
      const syns = [f.key, ...(productSynonyms[f.key] || [])];
      const found = fileHeaders.find((h) => syns.some((s) => s.toLowerCase() === h.trim().toLowerCase()));
      if (found) nextMapping[f.key] = found;
    });
    return nextMapping;
  }

  const resetState = () => {
    setRows([]);
    setStep(0);
    setFilename('');
    setFileHeaders([]);
    setMapping({});
    setError('');
    setImporting(false);
    setSelectedRowIndices(new Set());
    setPreviewPage(1);
  };

  const toggleRowSelection = (index: number) => {
    setSelectedRowIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const toggleAllRowSelection = () => {
    setSelectedRowIndices((prev) => {
      if (prev.size === rows.length) return new Set();
      return new Set(rows.map((_, index) => index));
    });
  };

  const handleFile = (file?: File) => {
    setError('');
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!['xlsx', 'xls', 'csv'].includes(ext || '')) { setError('Choose an Excel (.xlsx, .xls) or CSV file.'); return; }
    if (file.size > 10 * 1024 * 1024) { setError('File is larger than 10 MB.'); return; }
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = (evt: ProgressEvent<FileReader>) => {
      try {
      if (!evt.target || !evt.target.result) {
        setError(tImport('fileReadError'));
        return;
      }
      let workbook: XLSX.WorkBook;
      if (ext === 'csv') {
        const text = evt.target.result as string;
        workbook = XLSX.read(text, { type: 'string' });
      } else {
        const data = new Uint8Array(evt.target.result as ArrayBuffer);
        workbook = XLSX.read(data, { type: 'array' });
      }
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as string[][];
      if (!json.length) {
        setError(tImport('fileEmpty'));
        return;
      }
      const fileHeadersRow = json[0].map((h) => String(h ?? '').trim());
      if (new Set(fileHeadersRow.filter(Boolean).map((header) => header.toLocaleLowerCase())).size !== fileHeadersRow.filter(Boolean).length) { setError('The file contains duplicate column headers. Rename duplicate headers and upload again.'); return; }
      const dataRows = json
        .slice(1)
        .map((row: string[]) => {
          const obj: Record<string, string> = {};
          fileHeadersRow.forEach((h, i) => {
            obj[h] = row[i] != null ? String(row[i]) : '';
          });
          return obj;
        })
        .filter(isNonEmptyRow);

      if (dataRows.length === 0) {
        setError(tImport('fileEmpty'));
        return;
      }

      const autoMapping = getAutomap(fileHeadersRow);
      // Keep all source headers so custom distributor column names can be mapped manually.
      setFileHeaders(fileHeadersRow);
      setRows(dataRows);
      setMapping(autoMapping);
      setSelectedRowIndices(new Set());
      setPreviewPage(1);
      setStep(1);
      } catch { setError('The file could not be read. Check that it is a valid Excel or CSV file.'); }
    };
    reader.onerror = () => setError('The file could not be read.');
    if (ext === 'csv') {
      reader.readAsText(file);
    } else {
      reader.readAsArrayBuffer(file);
    }
  };

  const getMappedRows = (): ProductImportRow[] => {
    return rows.map((row: Record<string, string>): ProductImportRow => {
      const mapped: Partial<ProductImportRow> = {};
      productFields.forEach((f) => {
        const col = mapping[f.key];
        mapped[f.key as keyof ProductImportRow] = col ? row[col] : '';
      });

      mapped['Product ID'] = generateProductId();
      mapped['Status'] = 'Draft';
      mapped['Product Category'] = '';
      mapped['SKU'] = '';
      mapped['Purchase Price'] = '';
      mapped['Selling Price'] = '';
      mapped['Stock Quantity'] = '0';
      mapped['Low Stock Threshold'] = '0';
      mapped['MOQ'] = '';
      mapped['Stock Status'] = 'Out of Stock';

      return mapped as ProductImportRow;
    });
  };

  const mappedRows = getMappedRows();
  const selectedMappedRows = mappedRows.filter((_, index) => selectedRowIndices.has(index));
  const allRowsSelected = rows.length > 0 && selectedRowIndices.size === rows.length;
  const someRowsSelected = selectedRowIndices.size > 0 && !allRowsSelected;
  const totalPreviewPages = Math.max(1, Math.ceil(mappedRows.length / PREVIEW_PAGE_SIZE));
  const safePreviewPage = Math.min(previewPage, totalPreviewPages);
  const previewFrom = mappedRows.length === 0 ? 0 : (safePreviewPage - 1) * PREVIEW_PAGE_SIZE + 1;
  const previewTo = Math.min(safePreviewPage * PREVIEW_PAGE_SIZE, mappedRows.length);
  const pageStartIndex = (safePreviewPage - 1) * PREVIEW_PAGE_SIZE;
  const pagedPreviewRows = mappedRows.slice(pageStartIndex, pageStartIndex + PREVIEW_PAGE_SIZE);

  const validateRows = () => {
    const required = ['Product Name', 'Description', 'Product Type', 'Brand'];
    const mappingErrors = getDuplicateImportMappingErrors(mapping, Object.fromEntries(productFields.map((field) => [field.key, field.slug])));
    if (mappingErrors.length) return mappingErrors;
    const errors: string[] = [];
    const missingMappings = required.filter((field) => !mapping[field]);
    if (missingMappings.length) return [`Map all required columns: ${missingMappings.join(', ')}.`];
    rows.forEach((row, index) => {
      const line = index + 2;
      required.forEach((field) => {
        if (!String(row[mapping[field]] || '').trim()) errors.push(`Row ${line}: ${field} is required.`);
      });
    });
    return errors.slice(0, 10).concat(errors.length > 10 ? [`And ${errors.length - 10} more row error(s).`] : []);
  };

  const handleContinueToPreview = () => {
    const errors = validateRows();
    if (errors.length) { setError(errors.join(' ')); return; }
    setError('');
    setSelectedRowIndices(new Set(rows.map((_, index) => index)));
    setPreviewPage(1);
    setStep(2);
  };

  const handleImport = async () => {
    if (selectedMappedRows.length === 0) {
      setError(tImport('importNoneSelected'));
      return;
    }
    setImporting(true);
    setError('');
    try {
      await onImportAction(selectedMappedRows);
      resetState();
      onCloseAction();
    } catch {
      setError(tImport('importError'));
      setImporting(false);
    }
  };

  const draftNotice = (
    <div className="mb-3 p-3 bg-amber-50 border border-amber-200 rounded-lg">
      <p className="text-amber-900 text-sm font-medium">{tImport('draftNoticeTitle')}</p>
      <p className="text-amber-800 text-sm mt-1">{tImport('draftNoticeBody')}</p>
      <ul className="text-amber-800 text-xs mt-2 list-disc list-inside space-y-0.5">
        <li>{tImport('manualCompletion.images')}</li>
        <li>{tImport('manualCompletion.variants')}</li>
        <li>{tImport('manualCompletion.details')}</li>
      </ul>
    </div>
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded-2xl border border-[#e6e6e6] w-full max-w-6xl relative h-[85vh] max-h-[90vh] flex flex-col overflow-hidden">
        <button
          className="absolute top-3 right-3 p-2 rounded-full hover:bg-gray-100"
          onClick={() => {
            if (!importing) {
              resetState();
              onCloseAction();
            }
          }}
          disabled={importing}
        >
          <X className="w-5 h-5 text-black" />
        </button>
        <h2 className="shrink-0 text-xl font-bold text-black border-b border-gray-200 px-4 py-4 pr-14 flex items-center gap-2">
          <FileText className="w-5 h-5 text-[#0a61d7]" /> {tImport('title')}
        </h2>
        <div className={`flex-1 min-h-0 overflow-y-auto px-4 py-4 ${step === 0 ? "" : "pb-24"}`}>

        {step === 0 && (
          <ImportStartPanel
            title={tImport('productGuideTitle')}
            overview={tImport('productGuideOverview')}
            instructions={[
              tImport('productGuideInstruction0'),
              tImport('productGuideInstruction1'),
              tImport('productGuideInstruction2'),
              tImport('productGuideInstruction3'),
            ]}
            columns={[
              { name: tImport('productGuideColumn0Name'), required: true, description: tImport('productGuideColumn0Description') },
              { name: tImport('productGuideColumn1Name'), required: true, description: tImport('productGuideColumn1Description') },
              { name: tImport('productGuideColumn2Name'), required: true, description: tImport('productGuideColumn2Description') },
              { name: tImport('productGuideColumn3Name'), required: true, description: tImport('productGuideColumn3Description') },
              { name: tImport('productGuideColumn4Name'), description: tImport('productGuideColumn4Description') },
              { name: tImport('productGuideColumn5Name'), description: tImport('productGuideColumn5Description') },
            ]}
            exampleRows={[
              ['Bango Kecap Manis', 'Sweet soy sauce for retail stores', 'Food & Beverages', 'Bango', 'Sumber Rasa', 'Sauces'],
              ['Teh Botol Sosro', 'Jasmine tea in glass bottles', 'Food & Beverages', 'Sosro', 'Laut Biru Foods', 'Beverages'],
              ['Indomie Goreng', 'Instant fried noodles, 85g', 'Food & Beverages', 'Indomie', 'Gudang Timur', 'Noodles'],
            ]}
            exampleHint={tImport('exampleProductHint')}
            templateName="Lakupak_Product_Template.xlsx"
            onFileSelectedAction={handleFile}
            error={error}
            filename={filename}
          />
        )}
        {step === 1 && (
          <div className="flex flex-col gap-1">
            {error ? <div className="mb-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700" role="alert">{error}</div> : null}
            {draftNotice}
            <div className="mb-2 font-semibold text-black">{tImport('mapColumnsOptional')}</div>
            <div className="mb-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
              <p className="text-blue-700 text-sm">
                <strong>{tImport('flexibleImport')}</strong> {tImport('flexibleImportHint')}
              </p>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#e6e6e6] bg-white p-2">
              <table className="min-w-full text-xs font-medium text-left">
                <thead>
                  <tr className="text-gray-500 bg-gray-100 whitespace-nowrap">
                    <th className="py-2 px-3 font-medium uppercase">{tImport('field')}</th>
                    <th className="py-2 px-3 font-medium uppercase">{tImport('mapToColumn')}</th>
                  </tr>
                </thead>
                <tbody>
                  {productFields.map((f) => (
                    <tr key={f.key} className="whitespace-nowrap">
                      <td className="py-1 px-3 font-semibold text-black">{getFieldLabel(f.slug)}</td>
                      <td className="py-1 px-3">
                        <select
                          className="w-full border border-gray-200 rounded px-2 py-1 text-black text-xs"
                          value={mapping[f.key] || ''}
                          onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value }))}
                        >
                          <option value="">{tImport('notMapped')}</option>
                          {fileHeaders.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="absolute bottom-0 left-0 right-0 z-20 flex justify-end gap-2 bg-white text-sm border-t border-gray-200 px-4 py-4">
              <button
                type="button"
                className="px-4 py-2 rounded-lg bg-gray-100 text-gray-700 font-medium hover:bg-gray-200"
                onClick={() => {
                  setStep(0);
                  setRows([]);
                  setFilename('');
                  setFileHeaders([]);
                  setMapping({});
                  setSelectedRowIndices(new Set());
                  setPreviewPage(1);
                }}
              >
                {tImport('back')}
              </button>
              <button
                type="button"
                className="px-4 py-2 rounded-lg bg-[#0a61d7] text-white font-semibold hover:bg-[#084ba6] flex items-center gap-2"
                onClick={handleContinueToPreview}
                disabled={Object.keys(mapping).filter((k) => mapping[k]).length === 0}
              >
                {tImport('preview')}
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-3">
            {draftNotice}
            <div className="flex flex-wrap items-center justify-between gap-3 text-black">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#0a61d7]" />
                {tImport('previewRowsSelected', {
                  selected: selectedRowIndices.size,
                  total: rows.length,
                })}
              </div>
              <div className="flex items-center gap-2">
                <ImportSelectionCheckbox
                  checked={allRowsSelected}
                  indeterminate={someRowsSelected}
                  onToggle={toggleAllRowSelection}
                  ariaLabel={allRowsSelected ? tImport('deselectAll') : tImport('selectAll')}
                />
                <button
                  type="button"
                  className="text-sm text-gray-700 font-medium hover:text-black"
                  onClick={toggleAllRowSelection}
                >
                  {allRowsSelected ? tImport('deselectAll') : tImport('selectAll')}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#e6e6e6]">
              <table className="min-w-full text-xs font-medium text-left bg-white">
                <thead>
                  <tr className="text-gray-500 bg-gray-100 whitespace-nowrap">
                    <th className="py-2 px-3 font-medium uppercase w-12">
                      <ImportSelectionCheckbox
                        checked={allRowsSelected}
                        indeterminate={someRowsSelected}
                        onToggle={toggleAllRowSelection}
                        ariaLabel={allRowsSelected ? tImport('deselectAll') : tImport('selectAll')}
                      />
                    </th>
                    {productFields.map((f) => (
                      <th key={f.key} className="py-2 px-3 font-medium uppercase">
                        {getFieldLabel(f.slug)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedPreviewRows.map((row, idx) => {
                    const absoluteIndex = pageStartIndex + idx;
                    const isSelected = selectedRowIndices.has(absoluteIndex);
                    return (
                      <tr
                        key={`${safePreviewPage}-${absoluteIndex}`}
                        onClick={() => toggleRowSelection(absoluteIndex)}
                        className={`whitespace-nowrap text-black cursor-pointer ${
                          isSelected ? 'hover:bg-blue-50/40' : 'opacity-50 bg-gray-50 hover:bg-gray-100'
                        }`}
                      >
                        <td className="py-2 px-3">
                          <ImportSelectionCheckbox
                            checked={isSelected}
                            onToggle={() => toggleRowSelection(absoluteIndex)}
                            ariaLabel={tImport('selectRow', { index: absoluteIndex + 1 })}
                          />
                        </td>
                        {productFields.map((f) => (
                          <td key={f.key} className="py-2 px-3">
                            {String(row[f.key as keyof ProductImportRow] ?? '')}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <p className="text-gray-600">
                {tImport('previewShowing', {
                  from: previewFrom,
                  to: previewTo,
                  total: mappedRows.length,
                })}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="p-2 rounded-lg border border-[#e6e6e6] hover:bg-gray-50 disabled:opacity-50"
                  onClick={() => setPreviewPage((p) => Math.max(1, Math.min(p, totalPreviewPages) - 1))}
                  disabled={safePreviewPage <= 1 || importing}
                  aria-label={tImport('previousPage')}
                >
                  <ChevronLeft className="w-4 h-4 text-gray-600" />
                </button>
                <span className="min-w-[7rem] text-center text-gray-700 font-medium">
                  {tImport('previewPage', {
                    page: safePreviewPage,
                    totalPages: totalPreviewPages,
                  })}
                </span>
                <button
                  type="button"
                  className="p-2 rounded-lg border border-[#e6e6e6] hover:bg-gray-50 disabled:opacity-50"
                  onClick={() => setPreviewPage((p) => Math.min(totalPreviewPages, Math.max(1, p) + 1))}
                  disabled={safePreviewPage >= totalPreviewPages || importing}
                  aria-label={tImport('nextPage')}
                >
                  <ChevronRight className="w-4 h-4 text-gray-600" />
                </button>
              </div>
            </div>
            {error && (
              <div className="flex items-center gap-2 text-red-500 text-sm">
                <AlertTriangle className="w-4 h-4" /> {error}
              </div>
            )}
            <div className="absolute bottom-0 left-0 right-0 z-20 flex justify-end gap-2 bg-white text-sm border-t border-gray-200 px-4 py-4">
              <button
                type="button"
                className="px-4 py-2 rounded-lg bg-gray-100 text-gray-700 font-medium hover:bg-gray-200"
                onClick={() => setStep(1)}
                disabled={importing}
              >
                {tImport('back')}
              </button>
              <button
                type="button"
                className="min-w-[220px] justify-center px-4 py-2 rounded-lg bg-[#0a61d7] text-white font-semibold hover:bg-[#084ba6] flex items-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed disabled:hover:bg-[#0a61d7]"
                onClick={handleImport}
                disabled={importing || selectedRowIndices.size === 0}
              >
                {importing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" /> {tImport('importing')}
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />{' '}
                    {tImport('importButtonSelected', { count: selectedRowIndices.size })}
                  </>
                )}
              </button>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
