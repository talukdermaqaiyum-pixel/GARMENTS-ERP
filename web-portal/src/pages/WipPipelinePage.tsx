import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  AlertTriangle,
  Download,
  Grid3x3,
  Package,
  Pencil,
  Plus,
  Save,
  Scissors,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  isAdminRole,
  type ErpDataset,
  type ManualWipStage,
  type PoColorSize,
  type UserRole,
  type WipStageLog,
} from '../types/erp';
import { EXCESS_CUT_WARNING_PCT, computeWipBalances, fmtInt, fmtPct } from '../lib/ieFormulas';
import { validateWipStageSave } from '../lib/orderLifecycle';
import { downloadCsv } from '../lib/exportCsv';
import { TODAY_ISO } from '../data/seedData';
import { StatusBadge } from '../components/StatusBadge';
import { PastelKpiCard } from '../components/PastelKpiCard';
import { PoColorSizePanel } from '../components/PoColorSizePanel';

interface Props {
  data: ErpDataset;
  role: UserRole;
  wipTablesMissing?: boolean;
  onSaveWipLog: (entry: Omit<WipStageLog, 'id'>, editId?: string) => void;
  onDeleteWipLog: (id: string) => void;
  onSaveColorSize: (row: Omit<PoColorSize, 'id'>) => void;
  onDeleteColorSize: (id: string) => void;
}

const MANUAL_STAGES: Array<{ id: ManualWipStage; label: string }> = [
  { id: 'CUTTING', label: 'Cutting' },
  { id: 'INPUT', label: 'Line Input' },
  { id: 'FINISHING', label: 'Finishing' },
  { id: 'PACKING', label: 'Packing' },
  { id: 'SHIPMENT', label: 'Shipment' },
];

export const WipPipelinePage: React.FC<Props> = ({
  data,
  role,
  wipTablesMissing = false,
  onSaveWipLog,
  onDeleteWipLog,
  onSaveColorSize,
  onDeleteColorSize,
}) => {
  const canWriteWip = isAdminRole(role) || role === 'planner' || role === 'supervisor';
  const canDeleteWip = isAdminRole(role) || role === 'planner';

  const [tab, setTab] = useState<'pipeline' | 'matrix'>('pipeline');
  const [matrixOrderId, setMatrixOrderId] = useState(data.orders[0]?.id ?? '');
  useEffect(() => {
    if (data.orders.length > 0 && !data.orders.some((o) => o.id === matrixOrderId)) {
      setMatrixOrderId(data.orders[0].id);
    }
  }, [data.orders, matrixOrderId]);
  const [showLogModal, setShowLogModal] = useState(false);

  // Stage log form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [orderId, setOrderId] = useState(data.orders[0]?.id ?? '');
  const [stage, setStage] = useState<ManualWipStage>('CUTTING');
  const [color, setColor] = useState('ALL');
  const [date, setDate] = useState(TODAY_ISO);
  const [qty, setQty] = useState(500);
  const [remarks, setRemarks] = useState('');

  // History filter
  const [filterOrderId, setFilterOrderId] = useState('ALL');
  const [filterStage, setFilterStage] = useState<'ALL' | ManualWipStage>('ALL');

  const safeOrderId = data.orders.some((o) => o.id === orderId) ? orderId : (data.orders[0]?.id ?? '');

  const availableColors = useMemo(() => {
    const csColors = data.poColorSizes
      .filter((r) => r.order_style_id === safeOrderId)
      .map((r) => r.color);
    const ord = data.orders.find((o) => o.id === safeOrderId);
    const fallbackColors = ord
      ? ord.colors
          .split('/')
          .map((c) => c.trim())
          .filter(Boolean)
      : [];
    return [...new Set([...csColors, ...fallbackColors])];
  }, [data.poColorSizes, data.orders, safeOrderId]);

  const orderSummaries = useMemo(() => {
    return data.orders.map((ord) => {
      const logs = data.wipLogs.filter((l) => l.order_style_id === ord.id);
      const sumStage = (st: ManualWipStage) =>
        logs.filter((l) => l.stage === st).reduce((s, l) => s + l.qty, 0);
      const cut = sumStage('CUTTING');
      const input = sumStage('INPUT');
      const sewing = data.production
        .filter((p) => p.order_style_id === ord.id)
        .reduce((s, p) => s + p.good_qty, 0);
      const finishing = sumStage('FINISHING');
      const packing = sumStage('PACKING');
      const shipment = sumStage('SHIPMENT');
      const rejectQty = data.qc
        .filter((q) => q.order_style_id === ord.id)
        .reduce((s, q) => s + q.reject_qty, 0);
      const balances = computeWipBalances({
        orderQty: ord.qty,
        cut,
        input,
        sewing,
        finishing,
        packing,
        shipment,
        rejectQty,
      });
      const matrixQty = data.poColorSizes
        .filter((c) => c.order_style_id === ord.id)
        .reduce((s, c) => s + c.qty, 0);
      const isApproved = data.standards.some((s) => s.order_style_id === ord.id && s.status === 'APPROVED');
      const isAllocated = data.plans.some((p) => p.order_style_id === ord.id);
      return { ord, cut, input, sewing, finishing, packing, shipment, rejectQty, balances, matrixQty, isApproved, isAllocated };
    });
  }, [data.orders, data.wipLogs, data.production, data.qc, data.poColorSizes, data.standards, data.plans]);

  const totals = useMemo(() => {
    const t = orderSummaries.reduce(
      (acc, r) => {
        acc.cut += r.cut;
        acc.input += r.input;
        acc.sewing += r.sewing;
        acc.finishing += r.finishing;
        acc.packing += r.packing;
        acc.shipment += r.shipment;
        acc.rejectQty += r.rejectQty;
        acc.cuttingWip += r.balances.cuttingWip;
        acc.sewingWip += r.balances.sewingWip;
        acc.finPackWip += r.balances.finishingWip + r.balances.packingWip;
        acc.ready += r.balances.exFactoryBalance;
        if (r.balances.isExcessCut) acc.excessCutCount += 1;
        if (r.balances.effectiveShortfallRisk) acc.shortfallRiskCount += 1;
        return acc;
      },
      {
        cut: 0,
        input: 0,
        sewing: 0,
        finishing: 0,
        packing: 0,
        shipment: 0,
        rejectQty: 0,
        cuttingWip: 0,
        sewingWip: 0,
        finPackWip: 0,
        ready: 0,
        excessCutCount: 0,
        shortfallRiskCount: 0,
      },
    );
    return {
      ...t,
      cutToShipPct: t.cut > 0 ? (t.shipment / t.cut) * 100 : 0,
    };
  }, [orderSummaries]);

  const funnelData = useMemo(
    () => [
      { stage: 'Cutting', qty: totals.cut },
      { stage: 'Input', qty: totals.input },
      { stage: 'Sewing', qty: totals.sewing },
      { stage: 'Finishing', qty: totals.finishing },
      { stage: 'Packing', qty: totals.packing },
      { stage: 'Shipment', qty: totals.shipment },
    ],
    [totals],
  );
  const hasAnyFlow = funnelData.some((d) => d.qty > 0);

  const filteredLogs = useMemo(() => {
    return [...data.wipLogs]
      .filter((l) => {
        if (filterOrderId !== 'ALL' && l.order_style_id !== filterOrderId) return false;
        if (filterStage !== 'ALL' && l.stage !== filterStage) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [data.wipLogs, filterOrderId, filterStage]);

  const resetEdit = () => {
    setEditingId(null);
    setRemarks('');
    setShowLogModal(false);
  };

  const openCreateModal = () => {
    setEditingId(null);
    setRemarks('');
    setShowLogModal(true);
  };

  const handleStartEdit = (log: WipStageLog) => {
    setEditingId(log.id);
    setOrderId(log.order_style_id);
    setStage(log.stage);
    setColor(log.color || 'ALL');
    setDate(log.date);
    setQty(log.qty);
    setRemarks(log.remarks ?? '');
    setShowLogModal(true);
  };

  const handleDelete = (log: WipStageLog) => {
    if (!canDeleteWip) return;
    const ord = data.orders.find((o) => o.id === log.order_style_id);
    const ok = window.confirm(
      `Delete ${log.stage} entry?\n\n${ord?.style_id ?? ''} · ${log.date}\nColor: ${log.color} · Qty: ${log.qty} pcs`,
    );
    if (!ok) return;
    if (editingId === log.id) resetEdit();
    onDeleteWipLog(log.id);
  };

  const wipValidation = useMemo(() => {
    const orderLogsExclSelf = data.wipLogs.filter(
      (l) => l.order_style_id === safeOrderId && l.id !== editingId,
    );
    const sumStage = (st: ManualWipStage) =>
      orderLogsExclSelf.filter((l) => l.stage === st).reduce((s, l) => s + l.qty, 0);
    const prevInputTotal = data.wipLogs
      .filter((l) => l.order_style_id === safeOrderId && l.stage === 'INPUT')
      .reduce((s, l) => s + l.qty, 0);
    const prevFinishingTotal = data.wipLogs
      .filter((l) => l.order_style_id === safeOrderId && l.stage === 'FINISHING')
      .reduce((s, l) => s + l.qty, 0);
    const sewingTotal = data.production
      .filter((p) => p.order_style_id === safeOrderId)
      .reduce((s, p) => s + p.good_qty, 0);
    const qcRejectQty = data.qc
      .filter((q) => q.order_style_id === safeOrderId)
      .reduce((s, q) => s + q.reject_qty, 0);
    return validateWipStageSave({
      stage,
      qty,
      cutExclSelf: sumStage('CUTTING'),
      inputExclSelf: sumStage('INPUT'),
      prevInputTotal,
      sewingTotal,
      qcRejectQty,
      prevFinishingTotal,
      finishingExclSelf: sumStage('FINISHING'),
      packingExclSelf: sumStage('PACKING'),
      shipmentExclSelf: sumStage('SHIPMENT'),
    });
  }, [data.wipLogs, data.production, data.qc, safeOrderId, editingId, stage, qty]);

  const projectedCutWarning = useMemo(() => {
    if (stage !== 'CUTTING') return null;
    const ord = data.orders.find((o) => o.id === safeOrderId);
    if (!ord || ord.qty <= 0) return null;
    const otherCut = data.wipLogs
      .filter((l) => l.order_style_id === safeOrderId && l.stage === 'CUTTING' && l.id !== editingId)
      .reduce((s, l) => s + l.qty, 0);
    const projectedCut = otherCut + Math.max(0, Math.round(qty || 0));
    const pct = (projectedCut / ord.qty) * 100;
    if (pct <= EXCESS_CUT_WARNING_PCT) return null;
    return {
      projectedCut,
      orderQty: ord.qty,
      pct,
      excessQty: projectedCut - ord.qty,
    };
  }, [stage, data.orders, data.wipLogs, safeOrderId, editingId, qty]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteWip || !safeOrderId || qty < 0 || !wipValidation.valid) return;
    onSaveWipLog(
      {
        order_style_id: safeOrderId,
        stage,
        color: color || 'ALL',
        date,
        qty: Math.round(qty),
        remarks: remarks.trim(),
      },
      editingId ?? undefined,
    );
    resetEdit();
  };

  const handleExportWip = () => {
    downloadCsv(`garments_mes_wip_pipeline_${TODAY_ISO}.csv`, [
      [
        'Style',
        'PO',
        'Buyer',
        'Order Qty',
        'Cut',
        'Input',
        'Sew Out (Auto)',
        'Finishing',
        'Packing',
        'Shipment',
        'Cut WIP',
        'Line WIP',
        'Fin WIP',
        'Pack WIP',
        'Ready Stock',
        'Balance to Ship',
        'Ship %',
        'Cut %',
        'Excess Cut (>105%)',
        'QC Rejects',
        'Cut-to-Ship %',
        'Net After Reject',
        'Shortfall Risk Qty',
      ],
      ...orderSummaries.map((r) => [
        r.ord.style_id,
        r.ord.po_no,
        r.ord.buyer,
        r.ord.qty,
        r.cut,
        r.input,
        r.sewing,
        r.finishing,
        r.packing,
        r.shipment,
        r.balances.cuttingWip,
        r.balances.sewingWip,
        r.balances.finishingWip,
        r.balances.packingWip,
        r.balances.exFactoryBalance,
        r.balances.orderBalanceToShip,
        r.balances.shipPct.toFixed(1),
        r.balances.cutPct.toFixed(1),
        r.balances.isExcessCut ? `YES (+${r.balances.excessCutQty})` : 'NO',
        r.balances.rejectQty,
        r.balances.cutToShipPct.toFixed(1),
        r.balances.netSellableAfterReject,
        r.balances.shortfallRiskQty,
      ]),
    ]);
  };

  const stageLabel = (st: ManualWipStage) => MANUAL_STAGES.find((m) => m.id === st)?.label ?? st;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
            End-to-End Material Flow
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            WIP Pipeline &amp; Color/Size PO Breakdown
          </h2>
          <p className="text-xs text-slate-500">
            Cutting → Input → Sewing (auto from Floor Ops) → Finishing → Packing → Shipment, plus PO Color × Size matrix management.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setTab('pipeline')}
              className={`min-h-[36px] rounded-lg px-4 transition ${
                tab === 'pipeline' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              WIP Pipeline
            </button>
            <button
              type="button"
              onClick={() => setTab('matrix')}
              className={`min-h-[36px] rounded-lg px-4 transition ${
                tab === 'matrix' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
              }`}
            >
              Color / Size Matrix
            </button>
          </div>
          {tab === 'pipeline' && (
            <>
              <button
                type="button"
                onClick={handleExportWip}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" /> Export CSV
              </button>
              {canWriteWip && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white shadow-sm hover:bg-[#06636D]"
                >
                  <Plus className="h-4 w-4" /> Log WIP Stage
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {wipTablesMissing && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Optional SQL Required for Cloud Save:</strong> Run{' '}
            <code className="rounded bg-amber-100 px-1 font-mono text-[11px]">
              supabase/migrations/005_wip_and_color_size.sql
            </code>{' '}
            in Supabase SQL Editor to enable saving WIP stage logs &amp; Color/Size matrices to the live database.
          </span>
        </div>
      )}

      {tab === 'matrix' ? (
        <PoColorSizePanel
          data={data}
          role={role}
          selectedOrderId={matrixOrderId}
          onSelectOrder={setMatrixOrderId}
          onSaveColorSize={onSaveColorSize}
          onDeleteColorSize={onDeleteColorSize}
        />
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <PastelKpiCard
              title="Total Cut / Cut WIP"
              value={`${fmtInt(totals.cut)} pcs`}
              subtitle={`Wait Input: ${fmtInt(totals.cuttingWip)} · >105%: ${totals.excessCutCount}`}
              icon={<Scissors className="h-5 w-5" />}
              tone="teal"
              graphic="bars"
            />

            <PastelKpiCard
              title="Sewing Line WIP"
              value={`${fmtInt(totals.sewingWip)} pcs`}
              subtitle={`Input ${fmtInt(totals.input)} · Sewn ${fmtInt(totals.sewing)} (auto)`}
              icon={<Package className="h-5 w-5" />}
              tone="amber"
              graphic="wave"
            />

            <PastelKpiCard
              title="Fin + Packing WIP"
              value={`${fmtInt(totals.finPackWip)} pcs`}
              subtitle={`Finished ${fmtInt(totals.finishing)} · Packed ${fmtInt(totals.packing)}`}
              icon={<Package className="h-5 w-5" />}
              tone="indigo"
              graphic="bars"
            />

            <PastelKpiCard
              title="Shipped / Cut-to-Ship"
              value={`${fmtInt(totals.shipment)} pcs`}
              subtitle={`C2S ${fmtPct(totals.cutToShipPct, 1)} · Rej ${fmtInt(totals.rejectQty)} · Ready ${fmtInt(totals.ready)}`}
              icon={<Truck className="h-5 w-5" />}
              tone="emerald"
              graphic="wave"
            />
          </div>

          {(totals.excessCutCount > 0 || totals.shortfallRiskCount > 0) && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              <span className="font-semibold">
                {totals.excessCutCount > 0 && `${totals.excessCutCount} order(s) exceed ${EXCESS_CUT_WARNING_PCT}% cutting allowance.`}
                {totals.excessCutCount > 0 && totals.shortfallRiskCount > 0 && ' · '}
                {totals.shortfallRiskCount > 0 && `${totals.shortfallRiskCount} order(s) at shortfall risk after QC rejects (Cut − Reject < PO Qty).`}
              </span>
            </div>
          )}

          {/* Full-width Stage Flow Chart */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3">
              <h3 className="text-sm font-bold text-slate-900">Factory Stage Flow Summary</h3>
              <p className="text-xs text-slate-500">
                Cumulative pieces across active orders (Sewing updates automatically from Floor Operations).
              </p>
            </div>
            {hasAnyFlow ? (
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={funnelData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="stage" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip />
                    <Bar dataKey="qty" name="Total Pcs" fill="#087F8C" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="flex h-36 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 text-center">
                <Package className="mb-2 h-6 w-6 text-slate-300" />
                <div className="text-xs font-semibold text-slate-600">No WIP entries yet</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Use <strong className="text-slate-600">+ Log WIP Stage</strong> above to record Cutting or Line Input and view the stage flow.
                </div>
              </div>
            )}
          </div>

          {/* Log / Edit WIP Stage Modal */}
          {showLogModal && canWriteWip && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
              onClick={resetEdit}
            >
              <form
                onSubmit={handleSubmit}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {editingId ? 'Edit WIP Stage Log' : 'Log WIP Stage Qty'}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Record Cutting, Line Input, Finishing, Packing, or Shipment quantities.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={resetEdit}
                    aria-label="Close modal"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <label className="col-span-2 block">
                    <span className="font-semibold text-slate-700">Order / Style</span>
                    <select
                      value={safeOrderId}
                      onChange={(e) => {
                        setOrderId(e.target.value);
                        setColor('ALL');
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                    >
                      {data.orders.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.style_id} ({o.po_no}) — {o.buyer}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">Stage</span>
                    <select
                      value={stage}
                      onChange={(e) => setStage(e.target.value as ManualWipStage)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                    >
                      {MANUAL_STAGES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">Color</span>
                    <select
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                    >
                      <option value="ALL">ALL Colors</option>
                      {availableColors.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">Date</span>
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                      required
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">Qty (pcs)</span>
                    <input
                      type="number"
                      min={0}
                      value={qty}
                      onChange={(e) => setQty(Number(e.target.value))}
                      className="tnum mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-bold"
                      required
                    />
                  </label>
                  <label className="col-span-2 block">
                    <span className="font-semibold text-slate-700">Remarks</span>
                    <input
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Optional batch / carton / challan note"
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                    />
                  </label>
                </div>

                {wipValidation.upstreamStageLabel && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-700">
                    <span>
                      Upstream {wipValidation.upstreamStageLabel}:{' '}
                      <strong className="tnum text-slate-900">{fmtInt(wipValidation.upstreamTotal)} pcs</strong>
                      {' · '}Logged: <strong className="tnum text-slate-900">{fmtInt(wipValidation.currentStageTotalExclSelf)} pcs</strong>
                    </span>
                    <span className={(wipValidation.maxAllowedQty ?? 0) > 0 ? 'font-bold text-teal-700' : 'font-bold text-red-700'}>
                      Max Allowed: <span className="tnum">{fmtInt(wipValidation.maxAllowedQty ?? 0)} pcs</span>
                    </span>
                  </div>
                )}

                {!wipValidation.valid && wipValidation.error && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{wipValidation.error}</span>
                  </div>
                )}

                {projectedCutWarning && wipValidation.valid && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      <strong>Excess Cut Warning (&gt;{EXCESS_CUT_WARNING_PCT}%):</strong> Total Cut will reach{' '}
                      <strong className="tnum">{fmtInt(projectedCutWarning.projectedCut)}</strong> pcs ({fmtPct(projectedCutWarning.pct, 1)} of PO {fmtInt(projectedCutWarning.orderQty)}, +{fmtInt(projectedCutWarning.excessQty)} pcs). Confirm fabric consumption / buyer tolerance before saving.
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={resetEdit}
                    className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!wipValidation.valid}
                    className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[#087F8C] px-5 text-xs font-bold text-white shadow-sm hover:bg-[#06636D] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" />
                    {editingId ? 'Update Stage Entry' : `Save ${stageLabel(stage)} Entry`}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Order-wise WIP Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                Order-wise WIP Balance Board ({orderSummaries.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Style / PO</th>
                    <th className="px-3 py-3 text-right">Cut</th>
                    <th className="px-3 py-3 text-right">Input</th>
                    <th className="px-3 py-3 text-right text-teal-700">Sew (Auto)</th>
                    <th className="px-3 py-3 text-right">Finish</th>
                    <th className="px-3 py-3 text-right">Pack</th>
                    <th className="px-3 py-3 text-right text-emerald-700">Ship</th>
                    <th className="px-3 py-3 text-right">Cut→Ship / Rej</th>
                    <th className="px-3 py-3 text-right">Line WIP</th>
                    <th className="px-3 py-3 text-right">Ready Stock</th>
                    <th className="px-3 py-3 text-right">Bal to Ship</th>
                    <th className="px-3 py-3 text-right">Matrix</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orderSummaries.map((r) => {
                    const b = r.balances;
                    const hasWarn =
                      b.warningOverInput || b.warningOverSew || b.warningOverFinish || b.warningOverPack || b.warningOverShip;
                    return (
                      <tr key={r.ord.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-900">
                            <span>{r.ord.style_id}</span>
                            {!r.isApproved && (
                              <span
                                title="IE SMV not approved yet"
                                className="inline-flex items-center whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800"
                              >
                                Draft
                              </span>
                            )}
                            {r.isApproved && !r.isAllocated && (
                              <span
                                title="Not allocated on Line Loading Gantt yet"
                                className="inline-flex items-center whitespace-nowrap rounded-full border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600"
                              >
                                Unallocated
                              </span>
                            )}
                            {hasWarn && (
                              <span title="Downstream stage qty exceeds upstream stage qty">
                                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {r.ord.po_no} · {r.ord.buyer} · PO {fmtInt(r.ord.qty)}
                          </div>
                        </td>
                        <td className="tnum px-3 py-3 text-right">
                          <div className={`font-semibold ${b.isExcessCut ? 'text-amber-700' : ''}`}>{fmtInt(r.cut)}</div>
                          <div className={`text-[10px] ${b.isExcessCut ? 'font-bold text-amber-700' : 'text-slate-400'}`}>
                            {fmtPct(b.cutPct, 1)}{b.isExcessCut ? ' · Excess' : ''}
                          </div>
                        </td>
                        <td className={`tnum px-3 py-3 text-right ${b.warningOverInput ? 'font-bold text-amber-700' : ''}`}>
                          {fmtInt(r.input)}
                        </td>
                        <td className={`tnum px-3 py-3 text-right font-semibold ${b.warningOverSew ? 'text-amber-700' : 'text-teal-700'}`}>
                          {fmtInt(r.sewing)}
                        </td>
                        <td className={`tnum px-3 py-3 text-right ${b.warningOverFinish ? 'font-bold text-amber-700' : ''}`}>
                          {fmtInt(r.finishing)}
                        </td>
                        <td className={`tnum px-3 py-3 text-right ${b.warningOverPack ? 'font-bold text-amber-700' : ''}`}>
                          {fmtInt(r.packing)}
                        </td>
                        <td className="tnum px-3 py-3 text-right">
                          <div className={`font-bold ${b.warningOverShip ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {fmtInt(r.shipment)}
                          </div>
                          <div className="text-[10px] text-slate-400">{fmtPct(b.shipPct, 0)}</div>
                        </td>
                        <td className="tnum px-3 py-3 text-right whitespace-nowrap">
                          <div className="font-bold text-slate-800">
                            {r.cut > 0 ? fmtPct(b.cutToShipPct, 1) : '—'}
                          </div>
                          <div className={`text-[10px] ${b.effectiveShortfallRisk ? 'font-bold text-red-700' : b.rejectQty > 0 ? 'text-amber-700' : 'text-slate-400'}`}>
                            {b.effectiveShortfallRisk
                              ? `Short -${fmtInt(b.shortfallRiskQty)} (${fmtInt(b.rejectQty)} rej)`
                              : b.rejectQty > 0
                                ? `Rej ${fmtInt(b.rejectQty)} (${fmtPct(b.rejectPctOfCut, 1)})`
                                : r.cut > 0 && r.cut < r.ord.qty
                                  ? `To cut ${fmtInt(r.ord.qty - r.cut)}`
                                  : 'No rej'}
                          </div>
                        </td>
                        <td className="tnum px-3 py-3 text-right font-semibold text-amber-700">
                          {fmtInt(b.sewingWip)}
                        </td>
                        <td className="tnum px-3 py-3 text-right font-semibold text-slate-800">
                          {fmtInt(b.exFactoryBalance)}
                        </td>
                        <td className="tnum px-3 py-3 text-right font-bold text-slate-900">
                          {fmtInt(b.orderBalanceToShip)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setMatrixOrderId(r.ord.id);
                              setTab('matrix');
                            }}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[10px] font-bold text-teal-700 hover:bg-teal-50"
                          >
                            <Grid3x3 className="h-3 w-3" />
                            {r.matrixQty > 0 ? fmtInt(r.matrixQty) : 'Set'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Stage Log History */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                Stage Movement Logs ({filteredLogs.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={filterOrderId}
                  onChange={(e) => setFilterOrderId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
                >
                  <option value="ALL">All Orders</option>
                  {data.orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.style_id} ({o.po_no})
                    </option>
                  ))}
                </select>
                <select
                  value={filterStage}
                  onChange={(e) => setFilterStage(e.target.value as 'ALL' | ManualWipStage)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
                >
                  <option value="ALL">All Stages</option>
                  {MANUAL_STAGES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Order / Style</th>
                    <th className="px-4 py-3">Stage</th>
                    <th className="px-4 py-3">Color</th>
                    <th className="px-4 py-3 text-right">Qty</th>
                    <th className="px-4 py-3">Remarks</th>
                    {canWriteWip && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.map((l) => {
                    const ord = data.orders.find((o) => o.id === l.order_style_id);
                    const tone =
                      l.stage === 'SHIPMENT'
                        ? 'success'
                        : l.stage === 'PACKING' || l.stage === 'FINISHING'
                          ? 'info'
                          : 'neutral';
                    return (
                      <tr key={l.id} className={editingId === l.id ? 'bg-blue-50' : 'hover:bg-slate-50'}>
                        <td className="tnum px-4 py-2.5 text-slate-600">{l.date}</td>
                        <td className="px-4 py-2.5 font-bold text-slate-900">
                          {ord?.style_id} <span className="font-mono text-[10px] text-teal-700">{ord?.po_no}</span>
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge label={stageLabel(l.stage)} tone={tone} />
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{l.color}</td>
                        <td className="tnum px-4 py-2.5 text-right font-bold">{fmtInt(l.qty)}</td>
                        <td className="px-4 py-2.5 text-slate-500">{l.remarks || '—'}</td>
                        {canWriteWip && (
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleStartEdit(l)}
                              className="mr-1.5 inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                              aria-label="Edit WIP entry"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {canDeleteWip && (
                              <button
                                type="button"
                                onClick={() => handleDelete(l)}
                                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-red-600 hover:bg-red-50"
                                aria-label="Delete WIP entry"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {filteredLogs.length === 0 && (
                    <tr>
                      <td colSpan={canWriteWip ? 7 : 6} className="px-4 py-8 text-center text-slate-400">
                        No stage logs match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
