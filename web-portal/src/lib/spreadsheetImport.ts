import readXlsxFile from 'read-excel-file';
import type {
  MachineAsset,
  MachineAssetCategory,
  ObOperation,
  OrderStyle,
  StyleComplexity,
} from '../types/erp';
import { addDaysIso } from './ieFormulas';
import { TODAY_ISO } from '../data/seedData';

export type ImportTargetType = 'orders' | 'ob' | 'color_size' | 'machines';

export interface ParsedOrderImport {
  order: Omit<OrderStyle, 'id'>;
  initialSmv: number;
}

export interface ParsedObImport {
  op: Omit<ObOperation, 'id' | 'standard_id' | 'seq'>;
}

export interface ParsedColorSizeImport {
  color: string;
  size: string;
  qty: number;
}

export interface ParsedMachineImport {
  asset: Omit<MachineAsset, 'id'>;
}

export interface ImportPreviewRow<T> {
  rowNum: number;
  rawSummary: string;
  data: T | null;
  error: string | null;
}

/**
 * RFC-4180 compliant CSV / TSV parser (supports Excel copy-paste tabs and quoted fields).
 */
export function parseDelimitedText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLine = clean.split('\n').find((l) => l.trim().length > 0) ?? '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  return String(val).trim();
}

export async function readSpreadsheetFile(file: File): Promise<string[][]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xlsx')) {
    const rawRows = await readXlsxFile(file);
    return rawRows
      .map((r) => r.map(cellToString))
      .filter((r) => r.some((c) => c.length > 0));
  }
  const text = await file.text();
  return parseDelimitedText(text);
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findCol(headers: string[], aliases: string[]): number {
  const norm = headers.map(normalizeHeader);
  for (const alias of aliases) {
    const idx = norm.indexOf(normalizeHeader(alias));
    if (idx !== -1) return idx;
  }
  return -1;
}

function toIsoDate(raw: string, fallback: string): string {
  if (!raw) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return fallback;
}

export function parseOrdersMatrix(matrix: string[][]): ImportPreviewRow<ParsedOrderImport>[] {
  if (matrix.length < 2) return [];
  const headers = matrix[0];
  const iBuyer = findCol(headers, ['buyer', 'customer']);
  const iStyle = findCol(headers, ['styleid', 'style', 'styleno']);
  const iPo = findCol(headers, ['pono', 'po', 'ponumber']);
  const iItem = findCol(headers, ['item', 'itemcategory', 'product', 'garment']);
  const iComm = findCol(headers, ['commodity', 'type', 'fabric']);
  const iComp = findCol(headers, ['complexity', 'tier']);
  const iColors = findCol(headers, ['colors', 'color']);
  const iQty = findCol(headers, ['qty', 'quantity', 'orderqty', 'pcs']);
  const iSmv = findCol(headers, ['smv', 'sam']);
  const iEx = findCol(headers, ['exfactory', 'exfact', 'shipdate', 'deliverydate']);

  return matrix.slice(1).map((row, idx) => {
    const rowNum = idx + 2;
    const get = (i: number, fb = '') => (i >= 0 ? (row[i] ?? '').trim() : fb);
    const buyer = get(iBuyer);
    const styleId = get(iStyle).toUpperCase();
    const poNo = get(iPo).toUpperCase();
    const qty = Number(get(iQty).replace(/,/g, ''));
    const smv = Number(get(iSmv, '15')) || 15;
    const rawComm = get(iComm, 'WOVEN').toUpperCase();
    const commodity: 'WOVEN' | 'KNIT' = rawComm.includes('KNIT') ? 'KNIT' : 'WOVEN';
    const rawComp = get(iComp, 'SEMI_CRITICAL').toUpperCase();
    const complexity: StyleComplexity = rawComp.includes('CRIT') && !rawComp.includes('SEMI')
      ? 'CRITICAL'
      : rawComp.includes('BASIC')
        ? 'BASIC'
        : 'SEMI_CRITICAL';
    const exFactory = toIsoDate(get(iEx), addDaysIso(TODAY_ISO, 28));
    const itemCategory = get(iItem, 'Garment') || 'Garment';
    const colors = get(iColors, 'Assorted') || 'Assorted';

    const rawSummary = `${buyer || '?'} · ${styleId || '?'} · ${poNo || '?'} · ${Number.isFinite(qty) ? qty : '?'} pcs`;
    if (!buyer || !styleId || !poNo) {
      return { rowNum, rawSummary, data: null, error: 'Missing required Buyer, Style ID, or PO No' };
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      return { rowNum, rawSummary, data: null, error: 'Order Qty must be a positive number' };
    }

    return {
      rowNum,
      rawSummary,
      error: null,
      data: {
        initialSmv: Math.max(0.5, smv),
        order: {
          buyer,
          style_id: styleId,
          po_no: poNo,
          item_category: itemCategory,
          commodity,
          complexity,
          colors,
          qty: Math.round(qty),
          ex_factory: exFactory,
          gsm: commodity === 'KNIT' ? 200 : 0,
          dia: commodity === 'KNIT' ? 36 : 0,
          loss_pct: commodity === 'KNIT' ? 6 : 0,
          body_area_m2: 0.85,
          status: 'Open',
        },
      },
    };
  });
}

export function parseObMatrix(matrix: string[][]): ImportPreviewRow<ParsedObImport>[] {
  if (matrix.length < 2) return [];

  // Auto-detect the real OB table header row (handles TMS Excel metadata rows above row 10)
  let headerIdx = 0;
  for (let i = 0; i < Math.min(matrix.length, 25); i++) {
    const row = matrix[i];
    const hasOp = findCol(row, ['operation', 'operationname', 'operationprocessname', 'process', 'processname', 'name']) !== -1;
    const hasSmv = findCol(row, ['smv', 'smvmin', 'sam']) !== -1;
    if (hasOp && hasSmv) {
      headerIdx = i;
      break;
    }
  }

  const headers = matrix[headerIdx];
  const iSl = findCol(headers, ['sl', 'slno', 'seq', 'sno']);
  const iName = findCol(headers, ['operationprocessname', 'operationname', 'operation', 'processname', 'process', 'name']);
  const iMachine = findCol(headers, ['machinetype', 'machine', 'mc']);
  const iWorkers = findCol(headers, ['noofoperator', 'operators', 'operator', 'workers', 'mp', 'manpower', 'allocatedmp']);
  const iHelpers = findCol(headers, ['noofhelper', 'helpers', 'helper', 'hlp', 'hp']);
  const iIronmen = findCol(headers, ['noofironman', 'noofironmen', 'ironman', 'ironmen', 'iron', 'irn']);
  const iSmv = findCol(headers, ['smvmin', 'smv', 'sam']);
  const iRemarks = findCol(headers, ['remarks', 'remark', 'notes', 'note']);
  const iCrit = findCol(headers, ['critical', 'iscritical', 'qualityrisk']);

  const parsed: ImportPreviewRow<ParsedObImport>[] = [];
  for (let idx = headerIdx + 1; idx < matrix.length; idx++) {
    const row = matrix[idx];
    const rowNum = idx + 1;
    const get = (i: number, fb = '') => (i >= 0 ? (row[i] ?? '').trim() : fb);
    const slRaw = get(iSl).toUpperCase();
    const name = get(iName);
    const nameUpper = name.toUpperCase();

    // Stop or skip TOTAL / summary footer rows in TMS Excel templates
    if (
      slRaw === 'TOTAL' ||
      nameUpper === 'TOTAL' ||
      nameUpper.startsWith('TOTAL ') ||
      nameUpper.startsWith('GARMENT SMV') ||
      nameUpper.startsWith('LINE TARGET') ||
      nameUpper.startsWith('EFF. ADJ.') ||
      nameUpper.startsWith('PREPARED BY') ||
      nameUpper.startsWith('©')
    ) {
      if (slRaw === 'TOTAL' || nameUpper === 'TOTAL' || nameUpper.startsWith('TOTAL OPERATORS')) break;
      continue;
    }

    const rowHasAny = row.some((c) => c.trim().length > 0);
    if (!rowHasAny) continue;

    const machine = get(iMachine, 'SNLS') || 'SNLS';
    const smv = Number(get(iSmv).replace(/,/g, ''));
    const workers = Number(get(iWorkers, '1').replace(/,/g, ''));
    const helpers = Number(get(iHelpers, '0').replace(/,/g, ''));
    const ironmen = Number(get(iIronmen, '0').replace(/,/g, ''));
    const remarks = get(iRemarks);
    const critRaw = get(iCrit, 'NO').toUpperCase();
    const isCritical =
      critRaw === 'YES' ||
      critRaw === 'TRUE' ||
      critRaw === '1' ||
      critRaw.includes('CRIT') ||
      remarks.toUpperCase().includes('CRITICAL');

    const parsedWorkers = Number.isFinite(workers) && workers >= 0 ? Math.round(workers) : 1;
    const safeHelpers = Number.isFinite(helpers) && helpers >= 0 ? Math.round(helpers) : 0;
    const safeIronmen = Number.isFinite(ironmen) && ironmen >= 0 ? Math.round(ironmen) : 0;
    const safeWorkers = parsedWorkers === 0 && safeHelpers + safeIronmen === 0 ? 1 : parsedWorkers;
    const rawSummary = `${name || '?'} · ${machine} · SMV ${Number.isFinite(smv) ? smv : '?'} · ${safeWorkers} Op / ${safeHelpers} H/P / ${safeIronmen} Iron`;
    if (!name) {
      parsed.push({ rowNum, rawSummary, data: null, error: 'Missing Operation Name' });
      continue;
    }
    if (!Number.isFinite(smv) || smv <= 0) {
      parsed.push({ rowNum, rawSummary, data: null, error: 'SMV must be > 0' });
      continue;
    }
    parsed.push({
      rowNum,
      rawSummary,
      error: null,
      data: {
        op: {
          name,
          machine,
          smv,
          workers: safeWorkers,
          helpers: safeHelpers,
          ironmen: safeIronmen,
          remarks,
          is_critical: isCritical,
        },
      },
    });
  }
  return parsed;
}

export function parseColorSizeMatrix(matrix: string[][]): ImportPreviewRow<ParsedColorSizeImport>[] {
  if (matrix.length < 2) return [];
  const headers = matrix[0];
  const iColor = findCol(headers, ['color', 'colour', 'shade']);
  const iSize = findCol(headers, ['size']);
  const iQty = findCol(headers, ['qty', 'quantity', 'pcs']);

  return matrix.slice(1).map((row, idx) => {
    const rowNum = idx + 2;
    const get = (i: number, fb = '') => (i >= 0 ? (row[i] ?? '').trim() : fb);
    const color = get(iColor);
    const size = get(iSize).toUpperCase();
    const qty = Number(get(iQty).replace(/,/g, ''));
    const rawSummary = `${color || '?'} · Size ${size || '?'} · ${Number.isFinite(qty) ? qty : '?'} pcs`;
    if (!color || !size) return { rowNum, rawSummary, data: null, error: 'Missing Color or Size' };
    if (!Number.isFinite(qty) || qty <= 0) {
      return { rowNum, rawSummary, data: null, error: 'Qty must be > 0' };
    }
    return { rowNum, rawSummary, error: null, data: { color, size, qty: Math.round(qty) } };
  });
}

export function parseMachinePoolMatrix(matrix: string[][]): ImportPreviewRow<ParsedMachineImport>[] {
  if (matrix.length < 2) return [];
  const headers = matrix[0];
  const iCode = findCol(headers, ['code', 'assetcode', 'id']);
  const iCat = findCol(headers, ['category', 'type']);
  const iName = findCol(headers, ['name', 'assetname', 'description']);
  const iMcType = findCol(headers, ['machinetype', 'mctype', 'obmachine']);
  const iTotal = findCol(headers, ['totalqty', 'total', 'qty']);
  const iMaint = findCol(headers, ['inmaintenanceqty', 'maintenance', 'faulty', 'maint']);
  const iAlloc = findCol(headers, ['allocatedmanualqty', 'allocated', 'floorqty']);
  const iLoc = findCol(headers, ['location', 'floor', 'crib']);
  const iRem = findCol(headers, ['remarks', 'notes']);

  return matrix.slice(1).map((row, idx) => {
    const rowNum = idx + 2;
    const get = (i: number, fb = '') => (i >= 0 ? (row[i] ?? '').trim() : fb);
    const code = get(iCode).toUpperCase();
    const name = get(iName);
    const rawCat = get(iCat, 'MACHINE').toUpperCase();
    const category: MachineAssetCategory = rawCat.includes('FOLD') ? 'FOLDER' : 'MACHINE';
    const machineType = get(iMcType, 'SNLS') || 'SNLS';
    const totalQty = Number(get(iTotal).replace(/,/g, ''));
    const maintQty = Number(get(iMaint, '0').replace(/,/g, '')) || 0;
    const allocQty = Number(get(iAlloc, '0').replace(/,/g, '')) || 0;
    const location = get(iLoc, 'Floor 1') || 'Floor 1';
    const remarks = get(iRem, '');

    const rawSummary = `${code || '?'} · ${category} · ${name || '?'} (${machineType}) · Qty ${Number.isFinite(totalQty) ? totalQty : '?'}`;
    if (!code || !name) return { rowNum, rawSummary, data: null, error: 'Missing Code or Name' };
    if (!Number.isFinite(totalQty) || totalQty < 0) {
      return { rowNum, rawSummary, data: null, error: 'Total Qty must be >= 0' };
    }
    return {
      rowNum,
      rawSummary,
      error: null,
      data: {
        asset: {
          code,
          name,
          category,
          machine_type: machineType,
          total_qty: Math.round(totalQty),
          in_maintenance_qty: Math.max(0, Math.round(maintQty)),
          allocated_manual_qty: Math.max(0, Math.round(allocQty)),
          location,
          remarks,
        },
      },
    };
  });
}

export const SAMPLE_TEMPLATES: Record<ImportTargetType, { filename: string; rows: (string | number)[][] }> = {
  orders: {
    filename: 'template_orders_import.csv',
    rows: [
      ['Buyer', 'Style ID', 'PO No', 'Item', 'Commodity', 'Complexity', 'Colors', 'Qty', 'SMV', 'Ex-Factory'],
      ['H&M Studio', 'ST-2010', 'PO-8801', 'Oxford Shirt', 'WOVEN', 'SEMI_CRITICAL', 'White / Navy', 12000, 17.5, addDaysIso(TODAY_ISO, 30)],
      ['Next Wear', 'ST-2011', 'PO-8802', 'Crew Neck Tee', 'KNIT', 'BASIC', 'Black / Melange', 15000, 8.5, addDaysIso(TODAY_ISO, 25)],
    ],
  },
  ob: {
    filename: 'template_operation_bulletin.csv',
    rows: [
      ['Operation Name', 'Machine Type', 'SMV', 'Workers', 'Critical'],
      ['Collar Join & Topstitch', 'SNLS', 2.1, 4, 'YES'],
      ['Shoulder Overlock', '4T OL', 1.25, 2, 'NO'],
      ['Side Seam Close', 'FOFA', 1.9, 3, 'NO'],
    ],
  },
  color_size: {
    filename: 'template_color_size_matrix.csv',
    rows: [
      ['Color', 'Size', 'Qty'],
      ['Navy', 'S', 1200],
      ['Navy', 'M', 2200],
      ['Navy', 'L', 1800],
      ['White', 'M', 1500],
    ],
  },
  machines: {
    filename: 'template_machine_folder_pool.csv',
    rows: [
      ['Code', 'Category', 'Name', 'Machine Type', 'Total Qty', 'Maintenance', 'Allocated', 'Location', 'Remarks'],
      ['MC-KANSAI', 'MACHINE', 'Kansai Waistband Multi-Needle', 'Kansai', 10, 1, 6, 'Floor 1', 'Denim & Cargo lines'],
      ['FD-PIPING', 'FOLDER', 'Bias Piping Folder 14mm', 'SNLS', 8, 0, 3, 'IE Folder Crib', 'Woven shirt trim'],
    ],
  },
};
