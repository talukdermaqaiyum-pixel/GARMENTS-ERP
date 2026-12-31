import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { isAdminRole, type EfficiencyBasis, type ErpDataset, type HourlyProduction, type UserRole } from '../types/erp';
import {
  FULL_DAY_SLOT,
  activeLineDailyTarget,
  addDaysIso,
  earnedMinutes,
  effectiveManpower,
  entryWorkingHours,
  fmtInt,
  fmtPct,
  formatSlotLabel,
  grossAvailableMinutes,
  grossEfficiencyPct,
  hourlyCumulativeVariance,
  hourlyTarget,
  isFullDaySlot,
  netAvailableMinutes,
  netEfficiencyPct,
  peakPlanEffByTier,
  shiftHourIndex,
  standardPlanningLadder,
  workingDaysBetweenIso,
} from '../lib/ieFormulas';
import { NPT_REASON_CATALOG, TODAY_ISO } from '../data/seedData';
import { StatusBadge } from '../components/StatusBadge';
import { DailyBulkSheet, type PlanTargetInfo } from '../components/DailyBulkSheet';
import {
  canOrderBeCompleted,
  isSewingDonePendingShipment,
  sumOrderShippedQty,
  sumOrderWipStageQty,
  validateProductionLineInput,
} from '../lib/orderLifecycle';

interface Props {
  data: ErpDataset;
  role: UserRole;
  efficiencyBasis?: EfficiencyBasis;
  onAddProduction: (
    entry: Omit<HourlyProduction, 'id' | 'version'>,
    editEntryId?: string,
    options?: { skipReload?: boolean },
  ) => Promise<boolean> | boolean | void;
  onDeleteProduction: (entryId: string) => void;
  onSyncPending: () => void;
  onRefreshLive?: () => Promise<void> | void;
}

const SLOTS = [
  '08:00-09:00',
  '09:00-10:00',
  '10:00-11:00',
  '11:00-12:00',
  '13:00-14:00',
  '14:00-15:00',
  '15:00-16:00',
  '16:00-17:00',
  '17:00-18:00',
  '18:00-19:00',
];

export const FloorOpsPage: React.FC<Props> = ({
  data,
  role,
  efficiencyBasis = 'HELPER_INCLUSIVE',
  onAddProduction,
  onDeleteProduction,
  onSyncPending,
  onRefreshLive,
}) => {
  const canWrite = isAdminRole(role) || role === 'supervisor';
  const formRef = useRef<HTMLFormElement | null>(null);

  const [offlineMode, setOfflineMode] = useState(false);
  const [selectedDate, setSelectedDate] = useState(TODAY_ISO);
  const [entryMode, setEntryMode] = useState<'hourly' | 'daily'>('hourly');
  const [showSingleDailyForm, setShowSingleDailyForm] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [lineId, setLineId] = useState(data.lines[0]?.id ?? '');
  const [orderId, setOrderId] = useState(() => {
    const firstLineId = data.lines[0]?.id ?? '';
    return data.plans.find((p) => p.line_id === firstLineId)?.order_style_id ?? '';
  });
  const [hourSlot, setHourSlot] = useState('15:00-16:00');
  const [goodQty, setGoodQty] = useState(82);
  const [operators, setOperators] = useState(data.lines[0]?.std_operators ?? 30);
  const [helpers, setHelpers] = useState(data.lines[0]?.std_helpers ?? 5);
  const [nptMin, setNptMin] = useState(0);
  const [nptReason, setNptReason] = useState(NPT_REASON_CATALOG[0]);
  const [remarks, setRemarks] = useState('');
  const [actualHoursInput, setActualHoursInput] = useState('');

  // Table filters
  const [dateScope, setDateScope] = useState<'selected' | 'all'>('selected');
  const [filterLineId, setFilterLineId] = useState<string>('ALL');
  const [filterMode, setFilterMode] = useState<'all' | 'hourly' | 'daily'>('all');

  const holidaySet = useMemo(() => new Set(data.holidays.map((h) => h.date)), [data.holidays]);

  const getPlanTarget = (targetLineId: string, targetOrderId: string, dateIso: string): PlanTargetInfo => {
    const ord = data.orders.find((o) => o.id === targetOrderId);
    const std = data.standards.find((s) => s.order_style_id === targetOrderId);
    const smv = std?.smv ?? 18;
    const effPct = peakPlanEffByTier(ord?.complexity, smv);
    const plan = data.plans.find(
      (p) => p.line_id === targetLineId && p.order_style_id === targetOrderId,
    );
    const shiftHours = plan
      ? (data.shifts.find((sh) => sh.id === plan.shift_id)?.net_hours ?? 10)
      : 10;
    const isRepeat = Boolean(plan?.is_repeat_style);
    const line = data.lines.find((l) => l.id === targetLineId);
    const lineM = line ? effectiveManpower(line.std_operators, line.std_helpers, efficiencyBasis) : 0;

    let curvePct = 100;
    let effectiveHours = shiftHours;
    if (plan) {
      const ladder =
        std?.learning_curve && std.learning_curve.length > 0
          ? std.learning_curve
          : standardPlanningLadder(smv, isRepeat);
      const isPreStart = dateIso < plan.start_date;
      const wd = isPreStart ? 1 : workingDaysBetweenIso(plan.start_date, dateIso, holidaySet);
      if (wd >= 1 && ladder.length > 0) {
        curvePct = ladder[Math.min(wd - 1, ladder.length - 1)];
      }
      if (wd === 1) {
        const feedingMin = plan.feeding_time_min ?? std?.cot_min ?? 0;
        if (feedingMin > 0) {
          effectiveHours = Math.max(0.5, shiftHours - feedingMin / 60);
        }
      }
    }

    const dailyTargetQty = activeLineDailyTarget({
      hasAllocation: Boolean(plan),
      manpower: lineM,
      workingHours: effectiveHours,
      targetEffPct: effPct,
      curvePct,
      smvMin: smv,
    });
    return { dailyTargetQty, shiftHours: effectiveHours, curvePct, effPct, smv, isRepeat };
  };

  const activeSlot = entryMode === 'daily' ? FULL_DAY_SLOT : hourSlot;

  const assignedOrderIds = useMemo(
    () => new Set(data.plans.filter((p) => p.line_id === lineId).map((p) => p.order_style_id)),
    [data.plans, lineId],
  );
  const assignedOrders = useMemo(
    () => data.orders.filter((o) => assignedOrderIds.has(o.id)),
    [data.orders, assignedOrderIds],
  );

  // Keep lineId & default manpower synced when Supabase data loads asynchronously
  useEffect(() => {
    if (editingId) return;
    const activeLines = data.lines.filter((l) => l.active);
    const pool = activeLines.length > 0 ? activeLines : data.lines;
    if (pool.length > 0 && !data.lines.some((l) => l.id === lineId)) {
      const first = pool[0];
      setLineId(first.id);
      setOperators(first.std_operators);
      setHelpers(first.std_helpers);
    }
  }, [data.lines, lineId, editingId]);

  useEffect(() => {
    if (editingId) return;
    if (!orderId || !assignedOrderIds.has(orderId)) {
      setOrderId(assignedOrders[0]?.id ?? '');
    }
  }, [lineId, assignedOrderIds, assignedOrders, orderId, editingId]);

  const selectedLine = data.lines.find((l) => l.id === lineId);
  const selectedOrder = data.orders.find((o) => o.id === orderId);
  const selectedStd = data.standards.find((s) => s.order_style_id === orderId);
  const isAssignedToLine = Boolean(orderId && assignedOrderIds.has(orderId));
  const isDraftSmv = Boolean(selectedOrder && selectedStd?.status !== 'APPROVED');

  const planInfo = useMemo(
    () => getPlanTarget(lineId, orderId, selectedDate),
    [lineId, orderId, selectedDate, data.orders, data.standards, data.plans, data.shifts, data.lines, holidaySet],
  );

  const existingSlot = useMemo(
    () =>
      data.production.find(
        (p) =>
          p.id !== editingId &&
          p.line_id === lineId &&
          p.order_style_id === orderId &&
          p.date === selectedDate &&
          p.hour_slot === activeSlot,
      ),
    [data.production, editingId, lineId, orderId, selectedDate, activeSlot],
  );

  const editingEntry = useMemo(
    () => (editingId ? data.production.find((p) => p.id === editingId) ?? null : null),
    [data.production, editingId],
  );

  const sameDayConflictCount = useMemo(
    () =>
      data.production.filter(
        (p) =>
          p.id !== editingId &&
          p.line_id === lineId &&
          p.order_style_id === orderId &&
          p.date === selectedDate &&
          (entryMode === 'daily' ? !isFullDaySlot(p.hour_slot) : isFullDaySlot(p.hour_slot)),
      ).length,
    [data.production, editingId, lineId, orderId, selectedDate, entryMode],
  );

  const loggedTodayOnLineOrder = useMemo(
    () =>
      data.production
        .filter(
          (p) =>
            p.id !== editingId &&
            p.id !== existingSlot?.id &&
            p.line_id === lineId &&
            p.order_style_id === orderId &&
            p.date === selectedDate,
        )
        .reduce((sum, p) => sum + p.good_qty, 0),
    [data.production, editingId, existingSlot, lineId, orderId, selectedDate],
  );

  const priorGoodQty = useMemo(
    () =>
      data.production
        .filter((p) => p.order_style_id === orderId && p.id !== editingId && p.id !== existingSlot?.id)
        .reduce((sum, p) => sum + p.good_qty, 0),
    [data.production, orderId, editingId, existingSlot],
  );

  const orderShippedQty = useMemo(
    () => (orderId ? sumOrderShippedQty(orderId, data.wipLogs) : 0),
    [orderId, data.wipLogs],
  );

  const orderInputTotal = useMemo(
    () => (orderId ? sumOrderWipStageQty(orderId, 'INPUT', data.wipLogs) : 0),
    [orderId, data.wipLogs],
  );
  const orderFinishingTotal = useMemo(
    () => (orderId ? sumOrderWipStageQty(orderId, 'FINISHING', data.wipLogs) : 0),
    [orderId, data.wipLogs],
  );
  const lineInputCheck = useMemo(
    () =>
      validateProductionLineInput({
        goodQty,
        inputTotal: orderInputTotal,
        otherSewingTotal: priorGoodQty,
        finishingTotal: orderFinishingTotal,
        isUpdate: Boolean(editingId || existingSlot),
      }),
    [goodQty, orderInputTotal, priorGoodQty, orderFinishingTotal, editingId, existingSlot],
  );

  const projectedGoodTotal = priorGoodQty + Math.max(0, goodQty);
  const projectedStatus =
    selectedOrder && canOrderBeCompleted(selectedOrder.qty, orderShippedQty)
      ? 'Completed'
      : isAssignedToLine && projectedGoodTotal > 0
        ? 'Running'
        : selectedOrder?.status ?? 'Open';
  const sewingDonePendingShip = Boolean(
    selectedOrder && isSewingDonePendingShipment(selectedOrder.qty, projectedGoodTotal, orderShippedQty),
  );

  const m = effectiveManpower(operators, helpers, efficiencyBasis);
  const rawActualHours = actualHoursInput.trim();
  const parsedActualHoursNum = rawActualHours === '' ? NaN : Number(rawActualHours);
  const actualHoursInvalid =
    entryMode === 'daily' &&
    rawActualHours !== '' &&
    (!Number.isFinite(parsedActualHoursNum) || parsedActualHoursNum <= 0 || parsedActualHoursNum > 24);
  const parsedActualHours =
    entryMode === 'daily' &&
    rawActualHours !== '' &&
    Number.isFinite(parsedActualHoursNum) &&
    parsedActualHoursNum > 0 &&
    parsedActualHoursNum <= 24
      ? Number(parsedActualHoursNum.toFixed(2))
      : null;
  const activeHours = entryWorkingHours(activeSlot, planInfo.shiftHours, parsedActualHours);
  const gross = grossAvailableMinutes(m, activeHours);
  const nptExceedsGross = nptMin > gross;
  const net = netAvailableMinutes(gross, nptMin);
  const earned = earnedMinutes(goodQty, planInfo.smv);
  const gEff = grossEfficiencyPct(earned, gross);
  const nEff = netEfficiencyPct(earned, net);

  const actualHourlyTarget = isAssignedToLine
    ? hourlyTarget(m, planInfo.shiftHours, planInfo.effPct, planInfo.curvePct, planInfo.smv)
    : 0;

  const currentHourIdx = shiftHourIndex(hourSlot) ?? 1;
  const activePlan = useMemo(
    () => data.plans.find((p) => p.line_id === lineId && p.order_style_id === orderId) ?? null,
    [data.plans, lineId, orderId],
  );
  const isPreStartLog = Boolean(activePlan && selectedDate < activePlan.start_date);
  const totalEarlierSlots = Math.max(0, currentHourIdx - 1);
  const loggedEarlierHoursEntries = useMemo(
    () =>
      data.production.filter((p) => {
        if (
          p.id === editingId ||
          p.id === existingSlot?.id ||
          p.line_id !== lineId ||
          p.order_style_id !== orderId ||
          p.date !== selectedDate ||
          isFullDaySlot(p.hour_slot)
        ) {
          return false;
        }
        const idx = shiftHourIndex(p.hour_slot);
        return idx !== null && idx <= currentHourIdx;
      }),
    [data.production, editingId, existingSlot, lineId, orderId, selectedDate, currentHourIdx],
  );
  const loggedEarlierHoursToday = useMemo(
    () => loggedEarlierHoursEntries.reduce((sum, p) => sum + p.good_qty, 0),
    [loggedEarlierHoursEntries],
  );
  const loggedEarlierSlotCount = useMemo(() => {
    const slots = new Set<number>();
    loggedEarlierHoursEntries.forEach((p) => {
      const idx = shiftHourIndex(p.hour_slot);
      if (idx !== null && idx < currentHourIdx) slots.add(idx);
    });
    return slots.size;
  }, [loggedEarlierHoursEntries, currentHourIdx]);

  const projectedDayTotal = loggedTodayOnLineOrder + Math.max(0, goodQty);
  const cumUpToHourResult = useMemo(
    () =>
      hourlyCumulativeVariance({
        cumActualUpToHour: loggedEarlierHoursToday + Math.max(0, goodQty),
        perHourTarget: actualHourlyTarget,
        hourSlot: activeSlot,
        dailyCap: planInfo.dailyTargetQty,
      }),
    [loggedEarlierHoursToday, goodQty, actualHourlyTarget, activeSlot, planInfo.dailyTargetQty],
  );
  const dayVariance = projectedDayTotal - planInfo.dailyTargetQty;
  const orderBalanceAfter = selectedOrder ? selectedOrder.qty - (priorGoodQty + Math.max(0, goodQty)) : 0;

  const pendingCount = data.production.filter((p) => p.sync_status === 'PENDING').length;
  const syncedOnDate = data.production.filter(
    (p) => p.date === selectedDate && p.sync_status !== 'PENDING',
  ).length;

  const filteredLog = useMemo(() => {
    return [...data.production]
      .filter((p) => {
        if (dateScope === 'selected' && p.date !== selectedDate) return false;
        if (filterLineId !== 'ALL' && p.line_id !== filterLineId) return false;
        if (filterMode === 'hourly' && isFullDaySlot(p.hour_slot)) return false;
        if (filterMode === 'daily' && !isFullDaySlot(p.hour_slot)) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        if (a.hour_slot !== b.hour_slot) return b.hour_slot.localeCompare(a.hour_slot);
        return a.line_id.localeCompare(b.line_id);
      });
  }, [data.production, dateScope, selectedDate, filterLineId, filterMode]);

  const filteredStats = useMemo(() => {
    let totalQty = 0;
    let totalNpt = 0;
    let earnedSum = 0;
    let netSum = 0;
    filteredLog.forEach((p) => {
      totalQty += p.good_qty;
      totalNpt += p.npt_min;
      const info = getPlanTarget(p.line_id, p.order_style_id, p.date);
      const hrs = entryWorkingHours(p.hour_slot, info.shiftHours, p.actual_hours);
      const gr = grossAvailableMinutes(effectiveManpower(p.operators, p.helpers, efficiencyBasis), hrs);
      earnedSum += earnedMinutes(p.good_qty, info.smv);
      netSum += netAvailableMinutes(gr, p.npt_min);
    });
    return { totalQty, totalNpt, avgNetEff: netEfficiencyPct(earnedSum, netSum) };
  }, [filteredLog, data.orders, data.standards, data.plans, data.shifts, data.lines, holidaySet, efficiencyBasis]);

  const resetEdit = () => {
    setEditingId(null);
    setRemarks('');
    setActualHoursInput('');
  };

  const handleLineChange = (newLineId: string) => {
    setLineId(newLineId);
    const l = data.lines.find((x) => x.id === newLineId);
    if (l) {
      setOperators(l.std_operators);
      setHelpers(l.std_helpers);
    }
    const linePlanOrder = data.plans.find((p) => p.line_id === newLineId)?.order_style_id ?? '';
    setOrderId(linePlanOrder);
  };

  const handleStartEdit = (row: HourlyProduction) => {
    setEditingId(row.id);
    setSelectedDate(row.date);
    setEntryMode(isFullDaySlot(row.hour_slot) ? 'daily' : 'hourly');
    if (!isFullDaySlot(row.hour_slot)) {
      setHourSlot(row.hour_slot);
    }
    setLineId(row.line_id);
    setOrderId(row.order_style_id);
    setGoodQty(row.good_qty);
    setOperators(row.operators);
    setHelpers(row.helpers);
    setNptMin(row.npt_min);
    setNptReason(row.npt_reason_name ?? NPT_REASON_CATALOG[0]);
    setRemarks(row.remarks ?? '');
    setActualHoursInput(row.actual_hours != null ? String(row.actual_hours) : '');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDeleteRow = (row: HourlyProduction) => {
    const lineCode = data.lines.find((l) => l.id === row.line_id)?.code ?? row.line_id;
    const styleId = data.orders.find((o) => o.id === row.order_style_id)?.style_id ?? row.order_style_id;
    const ok = window.confirm(
      `Delete entry?\n\nLine ${lineCode} · ${styleId}\n${row.date} · ${formatSlotLabel(row.hour_slot)}\nGood Qty: ${row.good_qty} pcs`,
    );
    if (!ok) return;
    if (editingId === row.id) resetEdit();
    onDeleteProduction(row.id);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || nptExceedsGross || actualHoursInvalid || !isAssignedToLine || !orderId || sameDayConflictCount > 0 || !lineInputCheck.valid) return;
    const syncId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `sync-${Date.now()}`;
    onAddProduction(
      {
        client_sync_id: syncId,
        line_id: lineId,
        order_style_id: orderId,
        date: selectedDate,
        hour_slot: activeSlot,
        good_qty: Math.max(0, goodQty),
        operators: Math.max(0, operators),
        helpers: Math.max(0, helpers),
        npt_min: Math.max(0, nptMin),
        npt_reason_name: nptMin > 0 ? nptReason : null,
        remarks: remarks.trim(),
        actual_hours: parsedActualHours,
        sync_status: offlineMode ? 'PENDING' : 'SYNCED',
      },
      editingId ?? existingSlot?.id,
    );
    resetEdit();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
            Floor Operations
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Hourly &amp; Daily Production Entry
          </h2>
          <p className="text-xs text-slate-500">
            Log hourly or full-day sewing output by line, style, and date.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setOfflineMode((v) => !v)}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 text-xs font-bold transition ${
            offlineMode
              ? 'border-amber-300 bg-amber-50 text-amber-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {offlineMode ? <CloudOff className="h-4 w-4" /> : <Wifi className="h-4 w-4" />}
          {offlineMode ? 'Offline Queue Mode' : 'Online Auto-Sync'}
        </button>
      </div>

      {/* Date Picker & Mode Switch Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-4 w-4 text-teal-700" />
          <span className="text-xs font-bold text-slate-700">Production Date:</span>
          <button
            type="button"
            onClick={() => setSelectedDate((d) => addDaysIso(d, -1))}
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            title="Previous Day"
            aria-label="Previous Day"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) setSelectedDate(e.target.value);
            }}
            className="min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-900"
          />
          <button
            type="button"
            onClick={() => setSelectedDate((d) => addDaysIso(d, 1))}
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            title="Next Day"
            aria-label="Next Day"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          {selectedDate !== TODAY_ISO && (
            <button
              type="button"
              onClick={() => setSelectedDate(TODAY_ISO)}
              className="min-h-[36px] rounded-lg bg-slate-100 px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
            >
              Today
            </button>
          )}
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setEntryMode('hourly');
              if (editingId && editingEntry && isFullDaySlot(editingEntry.hour_slot)) resetEdit();
            }}
            className={`min-h-[36px] rounded-lg px-4 transition ${
              entryMode === 'hourly'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Hourly Entry
          </button>
          <button
            type="button"
            onClick={() => {
              setEntryMode('daily');
              if (editingId && editingEntry && !isFullDaySlot(editingEntry.hour_slot)) resetEdit();
            }}
            className={`min-h-[36px] rounded-lg px-4 transition ${
              entryMode === 'daily'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Daily Line Summary / Bulk
          </button>
        </div>
      </div>

      {/* Bulk Sheet (Daily Mode Only) */}
      {entryMode === 'daily' && (
        <DailyBulkSheet
          data={data}
          selectedDate={selectedDate}
          canWrite={canWrite}
          offlineMode={offlineMode}
          efficiencyBasis={efficiencyBasis}
          getPlanTarget={getPlanTarget}
          onSaveEntry={onAddProduction}
          onBatchComplete={onRefreshLive}
        />
      )}

      {/* Compact toggle bar when in Daily Bulk mode and single form is collapsed */}
      {entryMode === 'daily' && !editingEntry && !showSingleDailyForm && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-sm">
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <span>Need to record NPT reason or remarks for one line?</span>
            <button
              type="button"
              onClick={() => setShowSingleDailyForm(true)}
              className="font-bold text-teal-700 underline-offset-2 hover:underline"
            >
              Open single-line daily form
            </button>
          </div>
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={onSyncPending}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#162238] px-3 text-xs font-bold text-white hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Sync {pendingCount} Pending
            </button>
          )}
        </div>
      )}

      {/* Single Entry Form + Context/Sync Sidebar */}
      {(entryMode === 'hourly' || Boolean(editingEntry) || showSingleDailyForm) && (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              {editingEntry
                ? 'Edit Logged Entry'
                : entryMode === 'daily'
                  ? 'Single Line Daily Summary (with Remarks / NPT Reason)'
                  : 'Log Hourly Output'}
            </h3>
            <div className="flex items-center gap-2">
              {entryMode === 'daily' && !editingEntry && showSingleDailyForm && (
                <button
                  type="button"
                  onClick={() => setShowSingleDailyForm(false)}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" /> Hide
                </button>
              )}
              {editingEntry && (
                <button
                  type="button"
                  onClick={resetEdit}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" /> Cancel Edit
                </button>
              )}
              <StatusBadge label={canWrite ? 'Write Enabled' : 'Read Only'} tone={canWrite ? 'success' : 'neutral'} />
            </div>
          </div>

          {editingEntry && (
            <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
              <span>
                Editing <strong>Line {data.lines.find((l) => l.id === editingEntry.line_id)?.code}</strong>
                {' · '}<strong>{editingEntry.date}</strong>
                {' · '}<strong>{formatSlotLabel(editingEntry.hour_slot)}</strong>
              </span>
              <span className="text-[11px] font-semibold">Prev: {editingEntry.good_qty} pcs</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <label className="block">
              <span className="font-semibold text-slate-700">Sewing Line</span>
              <select
                value={lineId}
                onChange={(e) => handleLineChange(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                {data.lines.map((l) => (
                  <option key={l.id} value={l.id}>
                    Line {l.code} (Std {l.std_operators}+{l.std_helpers}M)
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-semibold text-slate-700">Allocated Style / PO</span>
              <select
                value={orderId}
                disabled={assignedOrders.length === 0}
                onChange={(e) => setOrderId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 disabled:bg-slate-50 disabled:text-slate-400"
              >
                {assignedOrders.length > 0 ? (
                  assignedOrders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.style_id} ({o.po_no}) · {o.status}
                    </option>
                  ))
                ) : (
                  <option value="">No style allocated to Line {selectedLine?.code ?? ''}</option>
                )}
              </select>
            </label>

            {entryMode === 'hourly' ? (
              <label className="block">
                <span className="font-semibold text-slate-700">Hour Slot</span>
                <select
                  value={hourSlot}
                  onChange={(e) => setHourSlot(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                >
                  {SLOTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block">
                <span className="flex items-center justify-between font-semibold text-slate-700">
                  <span>Actual Hours (incl. OT)</span>
                  <span className="tnum text-[10px] font-bold text-teal-700">
                    {actualHoursInvalid
                      ? '0.5–24h only'
                      : activeHours > 8
                        ? `+${Number((activeHours - 8).toFixed(2))}h OT`
                        : 'Regular'}
                  </span>
                </span>
                <input
                  type="number"
                  min={0.5}
                  max={24}
                  step={0.5}
                  placeholder={`Default ${planInfo.shiftHours}h`}
                  value={actualHoursInput}
                  onChange={(e) => setActualHoursInput(e.target.value)}
                  className={`tnum mt-1 w-full rounded-lg border px-3 py-2 font-bold ${
                    actualHoursInvalid
                      ? 'border-red-400 bg-red-50 text-red-700'
                      : 'border-teal-200 bg-teal-50/50 text-teal-950'
                  }`}
                />
              </label>
            )}

            <label className="block">
              <span className="font-semibold text-slate-700">Good Output (pcs)</span>
              <input
                type="number"
                min={0}
                value={goodQty}
                onChange={(e) => setGoodQty(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-bold"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Actual Operators</span>
              <input
                type="number"
                min={0}
                value={operators}
                onChange={(e) => setOperators(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Actual Helpers</span>
              <input
                type="number"
                min={0}
                value={helpers}
                onChange={(e) => setHelpers(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">NPT (Man-Minutes)</span>
              <input
                type="number"
                min={0}
                value={nptMin}
                onChange={(e) => setNptMin(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">NPT Reason</span>
              <select
                disabled={nptMin <= 0}
                value={nptReason}
                onChange={(e) => setNptReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 disabled:bg-slate-50"
              >
                {NPT_REASON_CATALOG.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="font-semibold text-slate-700">Remarks</span>
              <input
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional line supervisor note..."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </label>
          </div>

          {!isAssignedToLine && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-[11px] font-semibold text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Entry Blocked:</strong> No style is allocated to Line {selectedLine?.code ?? ''} in Line Loading Gantt. Production can only be logged for an allocated style.
              </span>
            </div>
          )}

          {isAssignedToLine && isDraftSmv && selectedOrder && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Notice:</strong> {selectedOrder.style_id} SMV is currently DRAFT — approve OB in IE Standards to re-lock target standards.
              </span>
            </div>
          )}

          {sameDayConflictCount > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-[11px] font-semibold text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Entry Blocked (Double-Count Prevention):</strong>{' '}
                {entryMode === 'daily'
                  ? `${sameDayConflictCount} hourly slot entry/entries already exist for Line ${selectedLine?.code ?? ''} · ${selectedOrder?.style_id ?? ''} on ${selectedDate}. Delete hourly rows first before logging FULL_DAY.`
                  : `A Daily Total (FULL_DAY) entry already exists for Line ${selectedLine?.code ?? ''} · ${selectedOrder?.style_id ?? ''} on ${selectedDate}. Delete the FULL_DAY entry first before logging hourly slots.`}
              </span>
            </div>
          )}

          {isAssignedToLine && !lineInputCheck.valid && lineInputCheck.error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-[11px] font-semibold text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Line Input Gate:</strong> {lineInputCheck.error}
              </span>
            </div>
          )}

          {nptExceedsGross && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-[11px] font-semibold text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                NPT ({nptMin} man-min) exceeds available Gross Time ({gross} man-min = {m}M × {activeHours}h × 60). Reduce NPT or check manpower.
              </span>
            </div>
          )}

          {existingSlot && !editingEntry && !nptExceedsGross && lineInputCheck.valid && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-[11px] text-blue-900">
              <strong>Slot Already Logged:</strong> Saving will <strong>update</strong> the existing{' '}
              {formatSlotLabel(activeSlot)} entry on {selectedDate} (prev: {existingSlot.good_qty} pcs, NPT: {existingSlot.npt_min}m).
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center text-xs">
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Total M · Hrs</div>
              <div className="tnum font-extrabold text-slate-900">
                {m} ({operators}+{helpers}) · {activeHours}h
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Gross Eff.</div>
              <div className="tnum font-extrabold text-slate-700">{fmtPct(gEff)}</div>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Net Eff.</div>
              <div className="tnum font-extrabold text-emerald-700">{fmtPct(nEff)}</div>
            </div>
          </div>

          {canWrite && (
            <button
              type="submit"
              disabled={nptExceedsGross || actualHoursInvalid || !isAssignedToLine || !orderId || sameDayConflictCount > 0 || !lineInputCheck.valid}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#087F8C] text-xs font-bold text-white hover:bg-[#06636D] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {editingEntry || existingSlot
                ? `Update ${formatSlotLabel(activeSlot)} Entry (${selectedDate})`
                : offlineMode
                  ? 'Save to Local Pending Queue'
                  : `Save & Sync ${formatSlotLabel(activeSlot)} Entry`}
            </button>
          )}
        </form>

        {/* Right Sidebar: Live Target vs Actual Context + Sync Status */}
        <div className="space-y-4 lg:col-span-2">
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Target vs Actual Context</h3>
              <p className="text-[11px] text-slate-500">
                Line {selectedLine?.code ?? '—'} · {selectedOrder?.style_id ?? '—'} · {selectedDate}
              </p>
            </div>

            <div className="space-y-2 text-xs">
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">
                    Day Plan Target {isAssignedToLine ? `(${planInfo.curvePct}% curve${isPreStartLog ? ' · Pre-start' : ''})` : ''}
                  </span>
                  <span className="tnum font-bold text-slate-900">
                    {isAssignedToLine && planInfo.dailyTargetQty > 0
                      ? `${fmtInt(planInfo.dailyTargetQty)} pcs`
                      : 'No target (Idle)'}
                  </span>
                </div>
                {isPreStartLog && activePlan && (
                  <div className="mt-1 text-[10px] font-medium text-amber-700">
                    Early log — planned Day 1 is {activePlan.start_date}. Using Day 1 {planInfo.curvePct}% curve with COT deduction.
                  </div>
                )}
              </div>
              {entryMode === 'hourly' && (
                <>
                  <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                    <span className="text-slate-600">Hourly Target (at {m}M)</span>
                    <span className="tnum font-bold text-slate-900">
                      {isAssignedToLine && actualHourlyTarget > 0
                        ? `${fmtInt(actualHourlyTarget)} pcs/h`
                        : 'No target (Idle)'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                    <span className="text-slate-600">
                      Cum. Target (up to Hr {cumUpToHourResult.hourNumber ?? currentHourIdx})
                    </span>
                    <span className="tnum font-bold text-slate-900">
                      {isAssignedToLine && cumUpToHourResult.cumTarget > 0
                        ? `${fmtInt(cumUpToHourResult.cumTarget)} pcs`
                        : 'No target'}
                    </span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                <span className="text-slate-600">Already Logged ({selectedDate})</span>
                <span className="tnum font-bold text-slate-900">{fmtInt(loggedTodayOnLineOrder)} pcs</span>
              </div>
              {entryMode === 'hourly' ? (
                <div className="rounded-xl bg-teal-50 px-3 py-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-teal-800">
                      Cum. up to Hr {cumUpToHourResult.hourNumber ?? currentHourIdx} (vs Cum. Target)
                    </span>
                    <span className="tnum font-extrabold text-teal-900">
                      {fmtInt(cumUpToHourResult.cumActual)} pcs
                      {isAssignedToLine && cumUpToHourResult.cumTarget > 0 && (
                        <span
                          className={`ml-1.5 text-[11px] ${
                            cumUpToHourResult.variance >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          (
                          {cumUpToHourResult.variance >= 0
                            ? `+${fmtInt(cumUpToHourResult.variance)}`
                            : fmtInt(cumUpToHourResult.variance)}
                          )
                        </span>
                      )}
                    </span>
                  </div>
                  {isAssignedToLine && totalEarlierSlots > 0 && loggedEarlierSlotCount < totalEarlierSlots && (
                    <div className="mt-1 text-[10px] font-medium text-teal-700/80">
                      {loggedEarlierSlotCount}/{totalEarlierSlots} earlier hour(s) logged — variance includes unlogged slots.
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-xl bg-teal-50 px-3 py-2">
                  <span className="font-semibold text-teal-800">After Saving (Day Total)</span>
                  <span className="tnum font-extrabold text-teal-900">
                    {fmtInt(projectedDayTotal)} pcs
                    {isAssignedToLine && planInfo.dailyTargetQty > 0 && (
                      <span className={`ml-1.5 text-[11px] ${dayVariance >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                        ({dayVariance >= 0 ? `+${fmtInt(dayVariance)}` : fmtInt(dayVariance)})
                      </span>
                    )}
                  </span>
                </div>
              )}
              {selectedOrder && (
                <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  <div className="flex items-center justify-between">
                    <span>Line Input / Available WIP:</span>
                    <strong className={`tnum ${lineInputCheck.valid ? 'text-teal-700' : 'text-red-700'}`}>
                      {fmtInt(lineInputCheck.inputTotal)} in · {fmtInt(lineInputCheck.availableLineWip)} avail
                    </strong>
                  </div>
                  <div className="mt-1">
                    Order Balance After Save:{' '}
                    <strong className="tnum text-slate-900">
                      {fmtInt(Math.max(0, orderBalanceAfter))} / {fmtInt(selectedOrder.qty)} pcs
                    </strong>
                  </div>
                  <div className="mt-1">
                    Auto Status → <strong className="text-emerald-700">{projectedStatus}</strong>
                    {sewingDonePendingShip && (
                      <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        Sewing Complete · Pending Shipment
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900">Sync Status</h3>
            <p className="text-[11px] text-slate-500">
              Saves entries automatically and prevents duplicates when reconnecting.
            </p>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                <span className="text-slate-600">Connection State</span>
                <StatusBadge label={offlineMode ? 'Offline Queue' : 'Online'} tone={offlineMode ? 'warning' : 'success'} />
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                <span className="text-slate-600">Pending Local Entries</span>
                <span className="tnum font-extrabold text-slate-900">{pendingCount}</span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                <span className="text-slate-600">Synced ({selectedDate})</span>
                <span className="tnum font-extrabold text-emerald-700">{syncedOnDate}</span>
              </div>
            </div>
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={onSyncPending}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#162238] text-xs font-bold text-white hover:bg-slate-800"
              >
                <RefreshCw className="h-4 w-4" /> Sync {pendingCount} Pending Entries
              </button>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Upgraded Log Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Production Logs ({filteredLog.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Total: <strong className="tnum text-slate-800">{fmtInt(filteredStats.totalQty)} pcs</strong>
              {' · '}NPT: <strong className="tnum text-slate-800">{fmtInt(filteredStats.totalNpt)}m</strong>
              {' · '}Avg Net Eff:{' '}
              <strong className={`tnum ${filteredLog.length > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                {filteredLog.length > 0 ? fmtPct(filteredStats.avgNetEff) : 'No data'}
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={dateScope}
              onChange={(e) => setDateScope(e.target.value as 'selected' | 'all')}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
            >
              <option value="selected">Selected Date ({selectedDate})</option>
              <option value="all">All Dates</option>
            </select>
            <select
              value={filterLineId}
              onChange={(e) => setFilterLineId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
            >
              <option value="ALL">All Lines</option>
              {data.lines.map((l) => (
                <option key={l.id} value={l.id}>
                  Line {l.code}
                </option>
              ))}
            </select>
            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as 'all' | 'hourly' | 'daily')}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
            >
              <option value="all">All Modes</option>
              <option value="hourly">Hourly Only</option>
              <option value="daily">Daily Totals Only</option>
            </select>
          </div>
        </div>

        <div className="erp-scroll overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Line</th>
                <th className="px-4 py-3">Style</th>
                <th className="px-4 py-3">Slot</th>
                <th className="px-4 py-3 text-right">Good Qty</th>
                <th className="px-4 py-3">Manpower (M)</th>
                <th className="px-4 py-3 text-right">Hrs</th>
                <th className="px-4 py-3 text-right">Net Eff%</th>
                <th className="px-4 py-3">NPT</th>
                <th className="px-4 py-3">Sync</th>
                {canWrite && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLog.map((p) => {
                const line = data.lines.find((l) => l.id === p.line_id);
                const ord = data.orders.find((o) => o.id === p.order_style_id);
                const info = getPlanTarget(p.line_id, p.order_style_id, p.date);
                const hrs = entryWorkingHours(p.hour_slot, info.shiftHours, p.actual_hours);
                const pm = effectiveManpower(p.operators, p.helpers, efficiencyBasis);
                const pGross = grossAvailableMinutes(pm, hrs);
                const pNet = netAvailableMinutes(pGross, p.npt_min);
                const pEff = netEfficiencyPct(earnedMinutes(p.good_qty, info.smv), pNet);
                const isDaily = isFullDaySlot(p.hour_slot);
                return (
                  <tr key={p.id} className={editingId === p.id ? 'bg-blue-50' : 'hover:bg-slate-50'}>
                    <td className="tnum px-4 py-2.5 text-slate-600">{p.date}</td>
                    <td className="px-4 py-2.5 font-bold text-slate-900">Line {line?.code}</td>
                    <td className="px-4 py-2.5 font-semibold text-teal-700">{ord?.style_id}</td>
                    <td className="px-4 py-2.5">
                      {isDaily ? (
                        <StatusBadge label="Daily Total" tone="info" />
                      ) : (
                        <span className="tnum">{p.hour_slot}</span>
                      )}
                    </td>
                    <td className="tnum px-4 py-2.5 text-right font-bold">{fmtInt(p.good_qty)}</td>
                    <td className="tnum px-4 py-2.5">
                      {p.operators}+{p.helpers} = {pm}
                    </td>
                    <td className="tnum px-4 py-2.5 text-right text-slate-600 whitespace-nowrap">
                      {hrs}h
                      {p.actual_hours != null && isDaily && (
                        <span className="ml-1 rounded bg-teal-50 px-1 py-0.5 text-[9px] font-bold text-teal-700">
                          {hrs > 8 ? `OT` : `ACT`}
                        </span>
                      )}
                    </td>
                    <td className="tnum px-4 py-2.5 text-right font-bold text-emerald-700">
                      {fmtPct(pEff)}
                    </td>
                    <td className="tnum px-4 py-2.5">
                      {p.npt_min > 0 ? `${p.npt_min}m${p.npt_reason_name ? ` (${p.npt_reason_name})` : ''}` : '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge
                        label={p.sync_status === 'PENDING' ? 'Pending' : 'Synced'}
                        tone={p.sync_status === 'PENDING' ? 'warning' : 'success'}
                      />
                    </td>
                    {canWrite && (
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(p)}
                          className="mr-1 inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                          title="Edit entry"
                          aria-label="Edit entry"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(p)}
                          className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-700"
                          title="Delete entry"
                          aria-label="Delete entry"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {filteredLog.length === 0 && (
                <tr>
                  <td colSpan={canWrite ? 11 : 10} className="px-4 py-8 text-center text-slate-400">
                    No production logs match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
