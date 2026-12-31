import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  Cell,
} from 'recharts';
import {
  AlertOctagon,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { isAdminRole, type EfficiencyBasis, type ErpDataset, type ObOperation, type UserRole } from '../types/erp';
import {
  DEFAULT_COT_CAP_MIN,
  balanceLossPct,
  bottleneckCycleTime,
  effectiveManpower,
  fmtNum,
  fmtPct,
  lineBalancingEfficiency,
  lineFeedingTimeMinutes,
  newStylePlanningLadder,
  operationCycleTime,
  peakPlanEffByTier,
  pitchTime,
  repeatStylePlanningLadder,
} from '../lib/ieFormulas';
import { downloadCsv } from '../lib/exportCsv';
import { parseObMatrix, readSpreadsheetFile, type ParsedObImport } from '../lib/spreadsheetImport';
import { StatusBadge } from '../components/StatusBadge';

interface Props {
  data: ErpDataset;
  role: UserRole;
  efficiencyBasis?: EfficiencyBasis;
  cotCapMin?: number;
  onAddOp: (standardId: string, op: Omit<ObOperation, 'id' | 'standard_id' | 'seq'>) => void;
  onUpdateOp?: (
    standardId: string,
    opId: string,
    updates: Partial<Omit<ObOperation, 'id' | 'standard_id' | 'seq'>>,
  ) => Promise<void> | void;
  onDeleteOp: (standardId: string, opId: string) => void;
  onToggleCriticalOp: (opId: string) => void;
  onApproveStd: (standardId: string) => void;
  onSaveQuickSmv?: (
    standardId: string,
    payload: { smv: number; targetEff: number; cotMin: number; approve: boolean },
  ) => Promise<void> | void;
  onImportOb?: (standardId: string, rows: ParsedObImport[], replaceExisting?: boolean) => Promise<void> | void;
  preselectedOrderId?: string | null;
  onClearPreselect?: () => void;
}

/** IE Standards & Operation Breakdown with Quick SMV Mode + TMS Excel OB (A–L) Import/Export. */
export const IeStandardsPage: React.FC<Props> = ({
  data,
  role,
  efficiencyBasis = 'HELPER_INCLUSIVE',
  cotCapMin = DEFAULT_COT_CAP_MIN,
  onAddOp,
  onUpdateOp,
  onDeleteOp,
  onToggleCriticalOp,
  onApproveStd,
  onSaveQuickSmv,
  onImportOb,
  preselectedOrderId,
  onClearPreselect,
}) => {
  const canEdit = isAdminRole(role) || role === 'ie';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState(data.orders[0]?.id ?? '');
  const [mode, setMode] = useState<'quick' | 'ob'>('ob');
  const [previewBasis, setPreviewBasis] = useState<EfficiencyBasis>(efficiencyBasis);
  const [workHrsPerDay, setWorkHrsPerDay] = useState(8);

  useEffect(() => {
    setPreviewBasis(efficiencyBasis);
  }, [efficiencyBasis]);

  useEffect(() => {
    if (preselectedOrderId && data.orders.some((o) => o.id === preselectedOrderId)) {
      setSelectedOrderId(preselectedOrderId);
      onClearPreselect?.();
      return;
    }
    if (data.orders.length > 0 && !data.orders.some((o) => o.id === selectedOrderId)) {
      setSelectedOrderId(data.orders[0].id);
    }
  }, [preselectedOrderId, data.orders, selectedOrderId, onClearPreselect]);

  // Add OB row form
  const [opName, setOpName] = useState('');
  const [machine, setMachine] = useState('SNLS');
  const [smv, setSmv] = useState('0.72');
  const [workers, setWorkers] = useState('1');
  const [helpers, setHelpers] = useState('0');
  const [ironmen, setIronmen] = useState('0');
  const [remarks, setRemarks] = useState('OK');
  const [isCritical, setIsCritical] = useState(false);

  // Inline edit OB row state
  const [editingOpId, setEditingOpId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editMachine, setEditMachine] = useState('');
  const [editWorkers, setEditWorkers] = useState('1');
  const [editHelpers, setEditHelpers] = useState('0');
  const [editIronmen, setEditIronmen] = useState('0');
  const [editSmv, setEditSmv] = useState('0.5');
  const [editRemarks, setEditRemarks] = useState('OK');

  // Import state
  const [importError, setImportError] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<ParsedObImport[] | null>(null);
  const [importSkipped, setImportSkipped] = useState(0);
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [importing, setImporting] = useState(false);

  const selectedOrder = useMemo(
    () => data.orders.find((o) => o.id === selectedOrderId),
    [data.orders, selectedOrderId],
  );
  const selectedStd = useMemo(
    () => data.standards.find((s) => s.order_style_id === selectedOrderId),
    [data.standards, selectedOrderId],
  );
  const ops = useMemo(
    () => (selectedStd ? data.operations.filter((o) => o.standard_id === selectedStd.id) : []),
    [data.operations, selectedStd],
  );

  // Quick SMV form state synced when switching style
  const [quickSmv, setQuickSmv] = useState('');
  const [quickEff, setQuickEff] = useState('');
  const [quickCot, setQuickCot] = useState('');
  const [savingQuick, setSavingQuick] = useState(false);

  useEffect(() => {
    if (!selectedStd) return;
    const baseSmv = ops.length > 0 ? ops.reduce((s, o) => s + o.smv, 0) : selectedStd.smv;
    const autoEff = selectedStd.target_eff > 0 ? selectedStd.target_eff : peakPlanEffByTier(selectedOrder?.complexity, baseSmv);
    const defaultCot = Math.round(lineFeedingTimeMinutes(baseSmv, false, cotCapMin));
    setQuickSmv(baseSmv > 0 ? String(Number(baseSmv.toFixed(2))) : '');
    setQuickEff(autoEff > 0 ? String(autoEff) : '65');
    setQuickCot(selectedStd.cot_min > 0 && selectedStd.cot_min <= 240 ? String(selectedStd.cot_min) : String(defaultCot));
    setImportPreview(null);
    setImportError(null);
    // Default to Quick SMV mode when no OB rows exist yet
    if (ops.length === 0) setMode('quick');
  }, [selectedStd?.id, selectedOrder?.complexity, cotCapMin]);

  const totalOperators = ops.reduce((s, o) => s + Math.max(0, o.workers), 0);
  const totalHelpers = ops.reduce((s, o) => s + Math.max(0, o.helpers ?? 0), 0);
  const totalIronmen = ops.reduce((s, o) => s + Math.max(0, o.ironmen ?? 0), 0);
  const totalSupport = totalHelpers + totalIronmen;
  const totalDirectAll = totalOperators + totalSupport;
  const activePreviewMp = effectiveManpower(totalOperators, totalSupport, previewBasis);
  const totalSmv = ops.length ? ops.reduce((s, o) => s + o.smv, 0) : selectedStd?.smv ?? 0;
  const criticalCount = ops.filter((o) => o.is_critical).length;

  // For standalone Helper/Ironman rows (Op = 0), compute row target & cycle time from H/P + Iron.
  // For sewing rows (Op > 0), keep Op as the station headcount so assisting helpers don't double machine capacity.
  const rowOutputMp = (op: Pick<ObOperation, 'workers' | 'helpers' | 'ironmen'>) =>
    op.workers > 0 ? op.workers : Math.max(0, op.helpers ?? 0) + Math.max(0, op.ironmen ?? 0);

  const rowStations = ops.map((o) => ({ smv: o.smv, workers: rowOutputMp(o) }));
  const totalStationMp = rowStations.reduce((s, r) => s + r.workers, 0);
  const bct = rowStations.length ? bottleneckCycleTime(rowStations) : 0;
  const pitch = totalStationMp > 0 ? pitchTime(totalSmv, totalStationMp) : 0;
  const lbe = bct > 0 && totalStationMp > 0 ? lineBalancingEfficiency(totalSmv, totalStationMp, bct) : 0;

  const looksMixedSummaryAndOp =
    ops.length >= 2 &&
    ops.some((o) => o.smv >= 8 && o.workers >= 10) &&
    ops.some((o) => o.smv < 3);

  const autoPeakEff = peakPlanEffByTier(selectedOrder?.complexity, totalSmv);
  const effectiveTargetEff = selectedStd?.target_eff && selectedStd.target_eff > 0 ? selectedStd.target_eff : autoPeakEff;
  const autoNewLadder = newStylePlanningLadder(totalSmv);
  const autoRepeatLadder = repeatStylePlanningLadder(totalSmv);

  const stdFeedingMin = Math.round(lineFeedingTimeMinutes(totalSmv, false, cotCapMin));
  const critFeedingMin = Math.round(lineFeedingTimeMinutes(totalSmv, true, cotCapMin));

  // Side-by-side target comparison (preview only — never mutates factory DB setting)
  const opOnlyTargetHr = totalSmv > 0 && totalOperators > 0 ? (totalOperators * 60) / totalSmv : 0;
  const hlpInclTargetHr = totalSmv > 0 && totalDirectAll > 0 ? (totalDirectAll * 60) / totalSmv : 0;
  const lineTargetHr100 = totalSmv > 0 && activePreviewMp > 0 ? (activePreviewMp * 60) / totalSmv : 0;
  const lineTargetDay100 = lineTargetHr100 * workHrsPerDay;
  const effLineTargetHr = lineTargetHr100 * (effectiveTargetEff / 100);
  const effLineTargetDay = effLineTargetHr * workHrsPerDay;

  const pitchChart = ops.map((o) => {
    const ct = operationCycleTime(o.smv, rowOutputMp(o));
    return {
      name: `#${o.seq}`,
      op: o.name,
      ct: Number(ct.toFixed(3)),
      isBottleneck: Math.abs(ct - bct) < 1e-4,
      isCritical: Boolean(o.is_critical),
    };
  });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStd || !opName.trim()) return;
    const cleanWorkers = Math.max(0, Math.round(Number(workers) || 0));
    const cleanHelpers = Math.max(0, Math.round(Number(helpers) || 0));
    const cleanIronmen = Math.max(0, Math.round(Number(ironmen) || 0));
    if (cleanWorkers + cleanHelpers + cleanIronmen < 1) {
      alert('Total manpower (Op + H/P + Iron) must be at least 1.');
      return;
    }
    onAddOp(selectedStd.id, {
      name: opName.trim(),
      machine: machine.trim() || 'SNLS',
      smv: Math.max(0.05, Number(smv) || 0.5),
      workers: cleanWorkers,
      helpers: cleanHelpers,
      ironmen: cleanIronmen,
      remarks: remarks.trim() || 'OK',
      is_critical: isCritical,
    });
    setOpName('');
    setWorkers('1');
    setHelpers('0');
    setIronmen('0');
    setRemarks('OK');
    setIsCritical(false);
  };

  const startEditOp = (op: ObOperation) => {
    setEditingOpId(op.id);
    setEditName(op.name);
    setEditMachine(op.machine);
    setEditWorkers(String(op.workers));
    setEditHelpers(String(op.helpers ?? 0));
    setEditIronmen(String(op.ironmen ?? 0));
    setEditSmv(String(op.smv));
    setEditRemarks(op.remarks || 'OK');
  };

  const saveEditOp = async (opId: string) => {
    if (!selectedStd || !onUpdateOp) return;
    const cleanWorkers = Math.max(0, Math.round(Number(editWorkers) || 0));
    const cleanHelpers = Math.max(0, Math.round(Number(editHelpers) || 0));
    const cleanIronmen = Math.max(0, Math.round(Number(editIronmen) || 0));
    if (cleanWorkers + cleanHelpers + cleanIronmen < 1) {
      alert('Total manpower (Op + H/P + Iron) must be at least 1.');
      return;
    }
    await onUpdateOp(selectedStd.id, opId, {
      name: editName.trim() || 'Operation',
      machine: editMachine.trim() || 'SNLS',
      workers: cleanWorkers,
      helpers: cleanHelpers,
      ironmen: cleanIronmen,
      smv: Math.max(0.05, Number(editSmv) || 0.5),
      remarks: editRemarks.trim() || 'OK',
    });
    setEditingOpId(null);
  };

  const handleQuickSave = async (approve: boolean) => {
    if (!selectedStd || !onSaveQuickSmv) return;
    const cleanSmv = Number(quickSmv);
    const cleanEff = Number(quickEff);
    const cleanCot = Number(quickCot);
    if (!Number.isFinite(cleanSmv) || cleanSmv <= 0) {
      alert('Total SMV must be greater than 0.');
      return;
    }
    setSavingQuick(true);
    try {
      await onSaveQuickSmv(selectedStd.id, {
        smv: Number(cleanSmv.toFixed(4)),
        targetEff: Number.isFinite(cleanEff) && cleanEff > 0 ? Math.min(100, cleanEff) : autoPeakEff || 65,
        cotMin: Number.isFinite(cleanCot) && cleanCot >= 0 ? Math.round(cleanCot) : stdFeedingMin,
        approve,
      });
    } finally {
      setSavingQuick(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setImportPreview(null);
    try {
      const matrix = await readSpreadsheetFile(file);
      const parsed = parseObMatrix(matrix);
      const valid = parsed.filter((r) => r.data !== null).map((r) => r.data!);
      const skipped = parsed.length - valid.length;
      if (valid.length === 0) {
        setImportError('No valid OB operations found. Check columns: Operation Name, Machine Type, No. of Operator, No. of Helper, SMV (Min).');
        return;
      }
      setImportPreview(valid);
      setImportSkipped(skipped);
      setMode('ob');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to read spreadsheet file.');
    }
  };

  const handleConfirmImport = async () => {
    if (!selectedStd || !importPreview || !onImportOb) return;
    setImporting(true);
    try {
      await onImportOb(selectedStd.id, importPreview, replaceExisting);
      setImportPreview(null);
      setImportSkipped(0);
    } finally {
      setImporting(false);
    }
  };

  const handleExportTmsCsv = () => {
    if (!selectedOrder || !selectedStd) return;
    const rows: Array<Array<string | number>> = [
      ['OPERATION BULLETIN (TMS FORMAT — CORRECTED IE FORMULAS)'],
      ['BUYER', selectedOrder.buyer, 'STYLE NO', selectedOrder.style_id, 'ITEM', selectedOrder.item_category],
      ['ORDER QTY', selectedOrder.qty, 'WORK HRS/DAY', workHrsPerDay, 'EFFICIENCY %', effectiveTargetEff],
      ['EFFICIENCY BASIS', previewBasis === 'OPERATOR_ONLY' ? 'Operator-Only ((Op*60)/SMV)' : 'Helper-Inclusive (((Op+Hlp)*60)/SMV)'],
      [],
      [
        'SL No.',
        'OPERATION / PROCESS NAME',
        'MACHINE TYPE',
        'NO. OF OPERATOR',
        'NO. OF HELPER (H/P)',
        'NO. OF IRONMAN',
        'SMV (Min)',
        'TARGET / HR (Row Op)',
        `TARGET / DAY (${workHrsPerDay}h)`,
        'TOTAL SMV (Share)',
        'EFF. TARGET /HR',
        'EFF. TARGET /DAY',
        'REMARKS',
      ],
    ];
    ops.forEach((op) => {
      const mpForRow = rowOutputMp(op);
      const rowTgtHr = op.smv > 0 ? (mpForRow * 60) / op.smv : 0;
      const rowTgtDay = rowTgtHr * workHrsPerDay;
      const effHr = rowTgtHr * (effectiveTargetEff / 100);
      const effDay = effHr * workHrsPerDay;
      rows.push([
        op.seq,
        op.name,
        op.machine,
        op.workers,
        op.helpers ?? 0,
        op.ironmen ?? 0,
        Number(op.smv.toFixed(2)),
        Number(rowTgtHr.toFixed(1)),
        Math.round(rowTgtDay),
        Number(op.smv.toFixed(2)),
        Number(effHr.toFixed(1)),
        Math.round(effDay),
        op.is_critical ? `CRITICAL${op.remarks && op.remarks !== 'OK' ? ` · ${op.remarks}` : ''}` : op.remarks || 'OK',
      ]);
    });
    rows.push([
      'TOTAL',
      `${ops.length} Operations`,
      '',
      totalOperators,
      totalHelpers,
      totalIronmen,
      Number(totalSmv.toFixed(2)),
      Number(lineTargetHr100.toFixed(1)),
      Math.round(lineTargetDay100),
      Number(totalSmv.toFixed(2)),
      Number(effLineTargetHr.toFixed(1)),
      Math.round(effLineTargetDay),
      '',
    ]);
    downloadCsv(`OB_${selectedOrder.style_id}_TMS.csv`, rows);
  };

  const handleDownloadTemplate = () => {
    downloadCsv('TMS_OB_Template.csv', [
      [
        'SL No.',
        'OPERATION / PROCESS NAME',
        'MACHINE TYPE',
        'NO. OF OPERATOR',
        'NO. OF HELPER (H/P)',
        'NO. OF IRONMAN',
        'SMV (Min)',
        'REMARKS',
      ],
      [1, 'FRONT FACING - OVERLOCKING', 'OVERLOCK', 1, 0, 0, 0.42, 'OK'],
      [2, 'FRONT FACING - JOINT', 'OVERLOCK', 2, 0, 0, 0.55, 'OK'],
      [3, 'COLLAR JOINT', 'P/M', 1, 1, 0, 0.78, 'CRITICAL'],
      [4, 'COLLAR / CUFF IRONING', 'IRON', 0, 0, 1, 0.65, 'OK'],
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Industrial Engineering</div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">IE Standards &amp; Operation Breakdown</h2>
          <p className="text-xs text-slate-500">
            Quick SMV Mode for Planning · Full TMS OB Format (.xlsx/.csv) Import &amp; Export · Capped Feeding Time (default {cotCapMin} min).
          </p>
        </div>

        {/* Active Factory Basis Badge + Preview-only Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            label={`Factory Rule: ${efficiencyBasis === 'OPERATOR_ONLY' ? 'Operator-Only' : 'Helper-Inclusive'}`}
            tone="info"
          />
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-[11px] font-bold shadow-sm">
            <button
              type="button"
              onClick={() => setPreviewBasis('HELPER_INCLUSIVE')}
              className={`min-h-[30px] rounded-lg px-2.5 ${
                previewBasis === 'HELPER_INCLUSIVE' ? 'bg-[#087F8C] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
              title="Preview only — does not change live factory setting"
            >
              Preview: Op+Hlp
            </button>
            <button
              type="button"
              onClick={() => setPreviewBasis('OPERATOR_ONLY')}
              className={`min-h-[30px] rounded-lg px-2.5 ${
                previewBasis === 'OPERATOR_ONLY' ? 'bg-[#087F8C] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
              title="Preview only — does not change live factory setting"
            >
              Preview: Op-Only
            </button>
          </div>
        </div>
      </div>

      {/* Style selector chips */}
      <div className="flex flex-wrap gap-2">
        {data.orders.map((o) => {
          const st = data.standards.find((s) => s.order_style_id === o.id);
          const active = o.id === selectedOrderId;
          return (
            <button
              key={o.id}
              onClick={() => setSelectedOrderId(o.id)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition ${
                active ? 'border-[#087F8C] bg-teal-50 text-teal-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{o.style_id}</span>
              <StatusBadge label={st?.status ?? 'DRAFT'} tone={st?.status === 'APPROVED' ? 'success' : 'warning'} />
            </button>
          );
        })}
      </div>

      {selectedStd && (
        <>
          {/* Summary Bar */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
            <StatBox
              label="Garment SMV"
              value={`${fmtNum(totalSmv)} min`}
              sub={
                ops.length > 0
                  ? `Sum of ${ops.length} ops · Eff ${effectiveTargetEff}%`
                  : `Quick SMV · Eff ${effectiveTargetEff}%`
              }
            />
            <StatBox
              label="Op / H/P / Iron"
              value={`${totalOperators} / ${totalHelpers} / ${totalIronmen}`}
              sub={`${totalDirectAll} total · ${criticalCount} Critical`}
            />
            <StatBox
              label={`Line Target (${previewBasis === 'OPERATOR_ONLY' ? 'Op' : 'Op+Hlp'})`}
              value={`${fmtNum(effLineTargetHr, 1)} /hr`}
              sub={`${Math.round(effLineTargetDay)} pcs / ${workHrsPerDay}h day`}
            />
            <StatBox label="Pitch / BCT" value={`${fmtNum(pitch, 3)} m`} sub={`BCT ${fmtNum(bct, 3)} m`} />
            <StatBox
              label="Line Balance"
              value={ops.length > 1 ? fmtPct(lbe) : '—'}
              sub={ops.length > 1 ? `Loss ${fmtPct(balanceLossPct(lbe))}` : 'Needs ≥2 ops'}
            />
            <StatBox
              label="Feeding Time (COT)"
              value={`${selectedStd.cot_min > 0 && selectedStd.cot_min <= 240 ? selectedStd.cot_min : stdFeedingMin} m`}
              sub={`Auto cap ${cotCapMin}m · Crit ${critFeedingMin}m`}
            />
          </div>

          {/* Preview Comparison Strip (only when helpers/ironmen > 0) */}
          {totalSupport > 0 && totalSmv > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900">
              <span>
                <strong>Formula Comparison (Preview Only):</strong>{' '}
                Operator-Only ({totalOperators} Op) = <strong>{Math.round(opOnlyTargetHr * (effectiveTargetEff / 100) * workHrsPerDay)} pcs/{workHrsPerDay}h</strong>{' '}
                vs Helper+Iron ({totalDirectAll} M) = <strong>{Math.round(hlpInclTargetHr * (effectiveTargetEff / 100) * workHrsPerDay)} pcs/{workHrsPerDay}h</strong>{' '}
                at {effectiveTargetEff}% Eff.
              </span>
              <span className="text-[11px] font-semibold text-sky-700">
                Change active rule in Master Data &amp; SOPs (Admin)
              </span>
            </div>
          )}

          {/* Dual Mode Switcher + Ladder Info */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setMode('quick')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 ${
                  mode === 'quick' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" /> Quick SMV Mode (Planning)
              </button>
              <button
                type="button"
                onClick={() => setMode('ob')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 ${
                  mode === 'ob' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Full OB Mode (TMS Excel · {ops.length})
              </button>
            </div>

            <div className="text-[11px] text-slate-600">
              <strong>New:</strong> [{autoNewLadder.join(' / ')}]% ·{' '}
              <strong>Repeat (≤6w):</strong> [{autoRepeatLadder.join(' / ')}]% ·{' '}
              <StatusBadge label={selectedStd.status} tone={selectedStd.status === 'APPROVED' ? 'success' : 'warning'} />
            </div>
          </div>

          {/* MODE 1: QUICK SMV MODE */}
          {mode === 'quick' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Quick SMV Setup &amp; Approval (No Dummy OB Needed)</h3>
                  <p className="text-xs text-slate-500">
                    For Planning speed: enter Garment Total SMV, Peak Plan Eff%, and realistic Feeding Time (COT) directly to unlock Line Loading Gantt.
                  </p>
                </div>
                {ops.length > 0 && (
                  <StatusBadge label={`OB Sum = ${fmtNum(ops.reduce((s, o) => s + o.smv, 0))}m`} tone="neutral" />
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <label className="block text-xs font-semibold text-slate-700">
                  Total Garment SMV (min)
                  <input
                    type="number"
                    step="0.01"
                    min="0.1"
                    disabled={!canEdit}
                    value={quickSmv}
                    onChange={(e) => setQuickSmv(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900 disabled:bg-slate-50"
                    placeholder="e.g., 9.67"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Peak Plan Efficiency (%)
                  <input
                    type="number"
                    min="10"
                    max="100"
                    disabled={!canEdit}
                    value={quickEff}
                    onChange={(e) => setQuickEff(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900 disabled:bg-slate-50"
                    placeholder="65"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Feeding Time / COT (min)
                  <input
                    type="number"
                    min="0"
                    max="480"
                    disabled={!canEdit}
                    value={quickCot}
                    onChange={(e) => setQuickCot(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900 disabled:bg-slate-50"
                    placeholder={String(cotCapMin)}
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Shift Hrs (Preview)
                  <input
                    type="number"
                    min="1"
                    max="16"
                    value={workHrsPerDay}
                    onChange={(e) => setWorkHrsPerDay(Math.max(1, Number(e.target.value) || 8))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900"
                  />
                </label>
              </div>

              {canEdit && onSaveQuickSmv && (
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={savingQuick}
                    onClick={() => handleQuickSave(false)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Save as Draft
                  </button>
                  <button
                    type="button"
                    disabled={savingQuick}
                    onClick={() => handleQuickSave(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white hover:bg-[#06636D] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {selectedStd.status === 'APPROVED' ? 'Update & Re-Approve SMV' : 'Save & Approve SMV'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* MODE 2: FULL OB (TMS EXCEL FORMAT) */}
          {mode === 'ob' && (
            <>
              {/* Pitch Diagram (meaningful when >= 2 operations) */}
              {pitchChart.length >= 2 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="text-sm font-bold text-slate-900">Operation Pitch Diagram</h3>
                  <p className="mb-4 text-xs text-slate-500">
                    Red bar = Bottleneck (BCT {fmtNum(bct, 3)}m) · Green dashed line = Pitch Time ({fmtNum(pitch, 3)} min)
                  </p>
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={pitchChart}>
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(val) => [`${val} min`, 'Cycle Time']} />
                        <ReferenceLine y={pitch} stroke="#10B981" strokeDasharray="5 4" strokeWidth={2} />
                        <Bar dataKey="ct" radius={[6, 6, 0, 0]}>
                          {pitchChart.map((entry, idx) => (
                            <Cell key={idx} fill={entry.isBottleneck ? '#DC2626' : entry.ct > pitch ? '#D97706' : '#087F8C'} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : (
                ops.length === 1 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                    Only 1 OB row found — Pitch Diagram &amp; Line Balance need at least 2 operations. Use <strong>Quick SMV Mode</strong> if you only need Total SMV, or import your <strong>TMS Excel OB (.xlsx / .csv)</strong> below.
                  </div>
                )
              )}

              {/* OB Table Toolbar + Import/Export */}
              <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Operation Bulletin — TMS Format ({ops.length} operations)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Corrected IE formulas: Garment SMV = SUM(SMV) · Row Target/Hr = (Op × 60) ÷ SMV (uses H/P + Iron when Op = 0)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.csv,.tsv,.txt"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                    {canEdit && onImportOb && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-bold text-teal-800 hover:bg-teal-100"
                      >
                        <Upload className="h-3.5 w-3.5" /> Import Excel / CSV
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleExportTmsCsv}
                      disabled={ops.length === 0}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <Download className="h-3.5 w-3.5" /> Export CSV
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadTemplate}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Template
                    </button>
                    {canEdit && ops.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onApproveStd(selectedStd.id)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-3.5 text-xs font-bold text-white hover:bg-[#06636D]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {selectedStd.status === 'APPROVED' ? 'Re-Approve SMV' : 'Approve SMV'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Possible Summary + Single-Op Double-Count Warning */}
                {looksMixedSummaryAndOp && (
                  <div className="mx-5 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    <strong>Possible double-count warning:</strong> One row looks like a full-garment summary (≥8 min SMV &amp; ≥10 Op) mixed with individual operations (&lt;3 min SMV). Delete the summary row if entering full OB, or use <strong>Quick SMV Mode</strong> for Total SMV only.
                  </div>
                )}

                {/* Import Error / Preview Banner */}
                {importError && (
                  <div className="mx-5 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    {importError}
                  </div>
                )}
                {importPreview && (
                  <div className="mx-5 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs text-teal-900">
                    <div>
                      <strong>{importPreview.length} operations ready</strong> to import
                      {importSkipped > 0 ? ` (${importSkipped} skipped)` : ''} · Sum SMV ={' '}
                      <strong>{fmtNum(importPreview.reduce((s, r) => s + r.op.smv, 0))} min</strong> ·{' '}
                      {importPreview.reduce((s, r) => s + r.op.workers, 0)} Op /{' '}
                      {importPreview.reduce((s, r) => s + (r.op.helpers ?? 0), 0)} H/P /{' '}
                      {importPreview.reduce((s, r) => s + (r.op.ironmen ?? 0), 0)} Iron.
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold">
                        <input
                          type="checkbox"
                          checked={replaceExisting}
                          onChange={(e) => setReplaceExisting(e.target.checked)}
                          className="accent-teal-600"
                        />
                        Replace existing OB
                      </label>
                      <button
                        type="button"
                        onClick={() => setImportPreview(null)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={importing}
                        onClick={handleConfirmImport}
                        className="rounded-lg bg-[#087F8C] px-3 py-1.5 font-bold text-white hover:bg-[#06636D] disabled:opacity-50"
                      >
                        {importing ? 'Importing…' : 'Confirm Import'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Add Form (Clearly labeled TMS + H/P + Ironman columns) */}
                {canEdit && (
                  <form onSubmit={handleAdd} className="grid grid-cols-2 items-end gap-2 border-b border-slate-100 px-5 py-3 text-xs sm:flex sm:flex-wrap">
                    <label className="col-span-2 block min-w-[180px] flex-1">
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-slate-400">Operation / Process</span>
                      <input value={opName} onChange={(e) => setOpName(e.target.value)} placeholder="e.g., Collar Joint / Ironing" className="w-full rounded-lg border border-slate-200 px-3 py-1.5" required />
                    </label>
                    <label className="block w-full sm:w-24">
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-slate-400">M/C Type</span>
                      <input value={machine} onChange={(e) => setMachine(e.target.value)} placeholder="SNLS" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </label>
                    <label className="block w-full sm:w-16">
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-slate-400">Op</span>
                      <input type="number" min={0} value={workers} onChange={(e) => setWorkers(e.target.value)} title="Set 0 for standalone H/P or Ironman process" className="tnum w-full rounded-lg border border-slate-200 px-2 py-1.5" />
                    </label>
                    <label className="block w-full sm:w-16">
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-teal-700">H/P</span>
                      <input type="number" min={0} value={helpers} onChange={(e) => setHelpers(e.target.value)} title="Helper / H/P" className="tnum w-full rounded-lg border border-teal-200 bg-teal-50/40 px-2 py-1.5" />
                    </label>
                    <label className="block w-full sm:w-16">
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-amber-700">Iron</span>
                      <input type="number" min={0} value={ironmen} onChange={(e) => setIronmen(e.target.value)} title="Ironman" className="tnum w-full rounded-lg border border-amber-200 bg-amber-50/40 px-2 py-1.5" />
                    </label>
                    <label className="block w-full sm:w-20">
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-slate-400">SMV</span>
                      <input type="number" step="0.01" min="0.05" value={smv} onChange={(e) => setSmv(e.target.value)} className="tnum w-full rounded-lg border border-slate-200 px-2 py-1.5" />
                    </label>
                    <label className="block w-full sm:w-24">
                      <span className="mb-0.5 block text-[10px] font-bold uppercase text-slate-400">Remarks</span>
                      <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="OK" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                    </label>
                    <div className="col-span-2 flex items-center gap-2 pb-0.5 sm:col-span-1">
                      <label className="flex cursor-pointer items-center gap-1 font-semibold text-red-700">
                        <input type="checkbox" checked={isCritical} onChange={(e) => setIsCritical(e.target.checked)} className="h-3.5 w-3.5 accent-red-600" />
                        Critical
                      </label>
                      <button type="submit" className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#087F8C] px-3 font-bold text-white hover:bg-[#06636D]">
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                  </form>
                )}

                {/* TMS A–L Table (+ Ironman & inline Edit) */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="sticky left-0 z-10 bg-slate-50 px-3 py-3">SL</th>
                        <th className="px-3 py-3">Operation / Process</th>
                        <th className="px-3 py-3">M/C Type</th>
                        <th className="px-2 py-3 text-right">Op</th>
                        <th className="px-2 py-3 text-right text-teal-700">H/P</th>
                        <th className="px-2 py-3 text-right text-amber-700">Iron</th>
                        <th className="px-2 py-3 text-right">SMV</th>
                        <th className="px-2 py-3 text-right">Tgt/Hr</th>
                        <th className="px-2 py-3 text-right">Tgt/Day</th>
                        <th className="px-2 py-3 text-right">Eff/Hr</th>
                        <th className="px-2 py-3 text-right">Eff/Day</th>
                        <th className="px-3 py-3">Risk / Remarks</th>
                        {canEdit && <th className="px-3 py-3 text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ops.map((op) => {
                        const isEditing = editingOpId === op.id;
                        const mpForRow = rowOutputMp(op);
                        const isSupportOnly = op.workers === 0 && mpForRow > 0;
                        const ct = operationCycleTime(op.smv, mpForRow);
                        const isBct = ops.length > 1 && Math.abs(ct - bct) < 1e-4;
                        const rowTgtHr = op.smv > 0 ? (mpForRow * 60) / op.smv : 0;
                        const rowTgtDay = rowTgtHr * workHrsPerDay;
                        const effHr = rowTgtHr * (effectiveTargetEff / 100);
                        const effDay = effHr * workHrsPerDay;

                        if (isEditing) {
                          return (
                            <tr key={op.id} className="bg-teal-50/50">
                              <td className="tnum sticky left-0 bg-teal-50 px-3 py-2 font-mono text-slate-600">{op.seq}</td>
                              <td className="px-2 py-1.5">
                                <input value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full min-w-[140px] rounded border border-teal-300 bg-white px-2 py-1 text-[11px]" />
                              </td>
                              <td className="px-2 py-1.5">
                                <input value={editMachine} onChange={(e) => setEditMachine(e.target.value)} className="w-20 rounded border border-teal-300 bg-white px-2 py-1 text-[11px]" />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input type="number" min={0} value={editWorkers} onChange={(e) => setEditWorkers(e.target.value)} className="tnum w-14 rounded border border-teal-300 bg-white px-1.5 py-1 text-right text-[11px]" />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input type="number" min={0} value={editHelpers} onChange={(e) => setEditHelpers(e.target.value)} className="tnum w-14 rounded border border-teal-400 bg-white px-1.5 py-1 text-right text-[11px]" />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input type="number" min={0} value={editIronmen} onChange={(e) => setEditIronmen(e.target.value)} className="tnum w-14 rounded border border-amber-400 bg-white px-1.5 py-1 text-right text-[11px]" />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input type="number" step="0.01" min="0.05" value={editSmv} onChange={(e) => setEditSmv(e.target.value)} className="tnum w-16 rounded border border-teal-300 bg-white px-1.5 py-1 text-right text-[11px]" />
                              </td>
                              <td colSpan={4} className="px-2 py-1.5 text-[10px] text-teal-700">Editing H/P, Ironman, Op &amp; SMV…</td>
                              <td className="px-2 py-1.5">
                                <input value={editRemarks} onChange={(e) => setEditRemarks(e.target.value)} className="w-24 rounded border border-teal-300 bg-white px-2 py-1 text-[11px]" />
                              </td>
                              <td className="px-2 py-1.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => saveEditOp(op.id)}
                                  className="mr-1 inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                                  aria-label="Save changes"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingOpId(null)}
                                  className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                                  aria-label="Cancel edit"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        }

                        return (
                          <tr key={op.id} className="hover:bg-slate-50">
                            <td className="tnum sticky left-0 bg-white px-3 py-2.5 font-mono text-slate-500">{op.seq}</td>
                            <td className="px-3 py-2.5 font-semibold text-slate-900">
                              {op.name}
                              {isBct && <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-[9px] font-bold text-red-700">BCT</span>}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">{op.machine}</td>
                            <td className={`tnum px-2 py-2.5 text-right font-semibold ${isSupportOnly ? 'text-slate-400' : ''}`}>{op.workers}</td>
                            <td className="tnum px-2 py-2.5 text-right font-semibold text-teal-700">{op.helpers ?? 0}</td>
                            <td className="tnum px-2 py-2.5 text-right font-semibold text-amber-700">{op.ironmen ?? 0}</td>
                            <td className="tnum px-2 py-2.5 text-right font-bold">{fmtNum(op.smv)}</td>
                            <td className="tnum px-2 py-2.5 text-right" title={isSupportOnly ? 'Calculated using H/P + Iron (Op = 0)' : 'Calculated using Op'}>
                              {fmtNum(rowTgtHr, 1)}
                              {isSupportOnly && <span className="ml-1 rounded bg-amber-50 px-1 py-0.5 text-[9px] font-semibold text-amber-700">H/I</span>}
                            </td>
                            <td className="tnum px-2 py-2.5 text-right text-slate-600">{Math.round(rowTgtDay)}</td>
                            <td className="tnum px-2 py-2.5 text-right font-semibold text-teal-700">{fmtNum(effHr, 1)}</td>
                            <td className="tnum px-2 py-2.5 text-right text-slate-600">{Math.round(effDay)}</td>
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  disabled={!canEdit}
                                  onClick={() => onToggleCriticalOp(op.id)}
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                    op.is_critical
                                      ? 'border-red-200 bg-red-50 text-red-700'
                                      : 'border-slate-200 bg-slate-50 text-slate-500'
                                  } ${canEdit ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                                >
                                  {op.is_critical && <AlertOctagon className="h-3 w-3" />}
                                  {op.is_critical ? 'Critical' : 'Std'}
                                </button>
                                <span className="text-[10px] text-slate-500">{op.remarks || 'OK'}</span>
                              </div>
                            </td>
                            {canEdit && (
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                {onUpdateOp && (
                                  <button
                                    type="button"
                                    onClick={() => startEditOp(op)}
                                    className="mr-1 inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg p-1.5 text-slate-600 hover:bg-teal-50 hover:text-teal-700"
                                    aria-label="Edit operation"
                                    title="Edit H/P, Ironman, Op, SMV"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  onClick={() => onDeleteOp(selectedStd.id, op.id)}
                                  className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                                  aria-label="Delete operation"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                      {ops.length > 0 && (
                        <tr className="border-t-2 border-slate-300 bg-slate-900 font-bold text-white">
                          <td colSpan={3} className="px-3 py-2.5 text-left uppercase tracking-wider">
                            TOTAL ({previewBasis === 'OPERATOR_ONLY' ? 'Operator-Only' : 'Op + H/P + Iron'})
                          </td>
                          <td className="tnum px-2 py-2.5 text-right">{totalOperators}</td>
                          <td className="tnum px-2 py-2.5 text-right text-teal-300">{totalHelpers}</td>
                          <td className="tnum px-2 py-2.5 text-right text-amber-300">{totalIronmen}</td>
                          <td className="tnum px-2 py-2.5 text-right">{fmtNum(totalSmv)}</td>
                          <td className="tnum px-2 py-2.5 text-right">{fmtNum(lineTargetHr100, 1)}</td>
                          <td className="tnum px-2 py-2.5 text-right">{Math.round(lineTargetDay100)}</td>
                          <td className="tnum px-2 py-2.5 text-right text-teal-300">{fmtNum(effLineTargetHr, 1)}</td>
                          <td className="tnum px-2 py-2.5 text-right text-teal-300">{Math.round(effLineTargetDay)}</td>
                          <td colSpan={canEdit ? 2 : 1} className="px-3 py-2.5 text-[10px] text-slate-300">
                            {workHrsPerDay}h · {effectiveTargetEff}% Eff
                          </td>
                        </tr>
                      )}
                      {ops.length === 0 && (
                        <tr>
                          <td colSpan={canEdit ? 13 : 12} className="px-4 py-8 text-center text-slate-500">
                            No OB operations yet. Import your <strong>TMS Excel OB (.xlsx / .csv)</strong> above, or switch to <strong>Quick SMV Mode</strong> to approve Total SMV directly.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};

const StatBox: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
    <div className="tnum mt-1 text-lg font-extrabold text-slate-900">{value}</div>
    {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
  </div>
);
