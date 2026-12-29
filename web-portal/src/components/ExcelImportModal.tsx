import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import type { ErpDataset } from '../types/erp';
import { downloadCsv } from '../lib/exportCsv';
import {
  SAMPLE_TEMPLATES,
  parseColorSizeMatrix,
  parseDelimitedText,
  parseMachinePoolMatrix,
  parseObMatrix,
  parseOrdersMatrix,
  readSpreadsheetFile,
  type ImportTargetType,
  type ParsedColorSizeImport,
  type ParsedMachineImport,
  type ParsedObImport,
  type ParsedOrderImport,
} from '../lib/spreadsheetImport';

interface Props {
  data: ErpDataset;
  initialTarget?: ImportTargetType;
  onClose: () => void;
  onImportOrders: (rows: ParsedOrderImport[]) => Promise<void>;
  onImportOb: (standardId: string, rows: ParsedObImport[]) => Promise<void>;
  onImportColorSize: (orderId: string, rows: ParsedColorSizeImport[]) => Promise<void>;
  onImportMachines: (rows: ParsedMachineImport[]) => Promise<void>;
}

const TARGET_LABELS: Record<ImportTargetType, string> = {
  orders: 'Orders & Styles',
  ob: 'Operation Bulletin (OB)',
  color_size: 'Color / Size Breakdown',
  machines: 'Machine & Folder Pool',
};

export const ExcelImportModal: React.FC<Props> = ({
  data,
  initialTarget = 'orders',
  onClose,
  onImportOrders,
  onImportOb,
  onImportColorSize,
  onImportMachines,
}) => {
  const [target, setTarget] = useState<ImportTargetType>(initialTarget);
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [selectedOrderId, setSelectedOrderId] = useState(data.orders[0]?.id ?? '');
  const [matrix, setMatrix] = useState<string[][]>([]);
  const [pasteText, setPasteText] = useState('');
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const selectedStandard = useMemo(
    () => data.standards.find((s) => s.order_style_id === selectedOrderId) ?? null,
    [data.standards, selectedOrderId],
  );

  const previewRows = useMemo(() => {
    if (matrix.length < 2) return [];
    if (target === 'orders') return parseOrdersMatrix(matrix);
    if (target === 'ob') return parseObMatrix(matrix);
    if (target === 'color_size') return parseColorSizeMatrix(matrix);
    return parseMachinePoolMatrix(matrix);
  }, [matrix, target]);

  const validCount = previewRows.filter((r) => !r.error && r.data).length;
  const errorCount = previewRows.length - validCount;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);
    setFileName(file.name);
    try {
      const parsed = await readSpreadsheetFile(file);
      if (parsed.length < 2) {
        setParseError('File must contain a header row plus at least one data row.');
        setMatrix([]);
      } else {
        setMatrix(parsed);
      }
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Unable to parse spreadsheet. Save as .xlsx or .csv.',
      );
      setMatrix([]);
    }
  };

  const handleParsePaste = () => {
    setParseError(null);
    const parsed = parseDelimitedText(pasteText);
    if (parsed.length < 2) {
      setParseError('Paste a header row plus at least one data row from Excel or Google Sheets.');
      setMatrix([]);
    } else {
      setMatrix(parsed);
    }
  };

  const handleDownloadTemplate = () => {
    const tpl = SAMPLE_TEMPLATES[target];
    downloadCsv(tpl.filename, tpl.rows);
  };

  const handleCommit = async () => {
    if (validCount === 0) return;
    setImporting(true);
    try {
      if (target === 'orders') {
        const rows = parseOrdersMatrix(matrix)
          .filter((r) => r.data)
          .map((r) => r.data!);
        await onImportOrders(rows);
      } else if (target === 'ob') {
        if (!selectedStandard) {
          alert('Selected order has no IE Standard yet.');
          return;
        }
        const rows = parseObMatrix(matrix)
          .filter((r) => r.data)
          .map((r) => r.data!);
        await onImportOb(selectedStandard.id, rows);
      } else if (target === 'color_size') {
        if (!selectedOrderId) return;
        const rows = parseColorSizeMatrix(matrix)
          .filter((r) => r.data)
          .map((r) => r.data!);
        await onImportColorSize(selectedOrderId, rows);
      } else {
        const rows = parseMachinePoolMatrix(matrix)
          .filter((r) => r.data)
          .map((r) => r.data!);
        await onImportMachines(rows);
      }
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/60 p-4">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-teal-50 text-teal-700">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Excel / CSV Bulk Importer</h3>
              <p className="text-xs text-slate-500">
                Upload <code>.xlsx</code> / <code>.csv</code> or paste directly from Excel with live row validation.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close importer"
            className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {/* Target & Template row */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="block text-xs">
                <span className="font-bold text-slate-700">Import Target</span>
                <select
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value as ImportTargetType);
                    setMatrix([]);
                    setFileName('');
                    setParseError(null);
                  }}
                  className="mt-1 block min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800"
                >
                  {(Object.keys(TARGET_LABELS) as ImportTargetType[]).map((k) => (
                    <option key={k} value={k}>
                      {TARGET_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>

              {(target === 'ob' || target === 'color_size') && (
                <label className="block text-xs">
                  <span className="font-bold text-slate-700">Target Order / Style</span>
                  <select
                    value={selectedOrderId}
                    onChange={(e) => setSelectedOrderId(e.target.value)}
                    className="mt-1 block min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800"
                  >
                    {data.orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.style_id} · {o.po_no} ({o.buyer})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-bold text-teal-800 hover:bg-teal-100"
            >
              <Download className="h-3.5 w-3.5" /> Download Sample Template
            </button>
          </div>

          {/* Input Mode Switch */}
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setInputMode('file')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 ${
                inputMode === 'file' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Upload className="h-3.5 w-3.5" /> Upload .xlsx / .csv
            </button>
            <button
              type="button"
              onClick={() => setInputMode('paste')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 ${
                inputMode === 'paste' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" /> Paste from Excel
            </button>
          </div>

          {inputMode === 'file' ? (
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center transition hover:border-teal-500 hover:bg-teal-50/40">
              <Upload className="mb-2 h-7 w-7 text-teal-600" />
              <span className="text-xs font-bold text-slate-800">
                {fileName ? `Loaded: ${fileName}` : 'Click to choose Excel (.xlsx) or CSV (.csv) file'}
              </span>
              <span className="mt-1 text-[11px] text-slate-500">
                Expected columns: {SAMPLE_TEMPLATES[target].rows[0].join(', ')}
              </span>
              <input
                type="file"
                accept=".xlsx,.csv,.tsv,.txt"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          ) : (
            <div className="space-y-2">
              <textarea
                rows={5}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={`Copy rows (including header) from Excel and paste here...\n${SAMPLE_TEMPLATES[target].rows[0].join('\t')}`}
                className="w-full rounded-xl border border-slate-200 p-3 font-mono text-[11px] outline-none focus:border-[#087F8C]"
              />
              <button
                type="button"
                onClick={handleParsePaste}
                className="rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-900"
              >
                Parse &amp; Validate Pasted Rows
              </button>
            </div>
          )}

          {parseError && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Validation Preview Table */}
          {previewRows.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <div className="font-bold text-slate-800">
                  Preview ({previewRows.length} rows detected)
                </div>
                <div className="flex items-center gap-3 font-bold">
                  <span className="text-emerald-700">✓ {validCount} valid</span>
                  {errorCount > 0 && <span className="text-red-600">✕ {errorCount} skipped</span>}
                </div>
              </div>
              <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Parsed Summary</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewRows.map((r) => (
                      <tr key={r.rowNum} className={r.error ? 'bg-red-50/50' : ''}>
                        <td className="tnum px-3 py-2 font-mono text-slate-500">#{r.rowNum}</td>
                        <td className="px-3 py-2 font-medium text-slate-800">{r.rawSummary}</td>
                        <td className="px-3 py-2">
                          {r.error ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-red-600">
                              <AlertCircle className="h-3.5 w-3.5" /> {r.error}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={validCount === 0 || importing}
            onClick={handleCommit}
            className="min-h-[38px] rounded-lg bg-[#087F8C] px-5 text-xs font-bold text-white hover:bg-[#06636D] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {importing ? 'Importing...' : `Import ${validCount} Valid Row${validCount === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
};
