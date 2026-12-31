import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calendar, Download, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { isAdminRole, type ChangeoverType, type EfficiencyBasis, type ErpDataset, type LineLoadingPlan, type UserRole } from '../types/erp';
import {
  DEFAULT_COT_CAP_MIN,
  addDaysIso,
  calculateRampUp,
  capacityUtilizationPct,
  computePlanLiveForecast,
  dailyTarget,
  daysDiffIso,
  directManpower,
  effectiveManpower,
  findOverlappingPlans,
  fmtInt,
  fmtNum,
  fmtPct,
  FULL_DAY_SLOT,
  isRepeatStyleWithin6Weeks,
  isWorkingDayIso,
  lineFeedingTimeMinutes,
  peakPlanEffByTier,
  planCapacityBeforeExFactoryMin,
  requiredMinutes,
  resolveNewStyleFirstDay,
  standardPlanningLadder,
} from '../lib/ieFormulas';
import type { PlanLiveForecastResult } from '../lib/ieFormulas';
import { StatusBadge } from '../components/StatusBadge';
import { TODAY_ISO } from '../data/seedData';
import { downloadCsv } from '../lib/exportCsv';
import {
  canOrderBeCompleted,
  getOrderAllocationSummary,
  getOrderPreProductionBlockers,
  sumOrderShippedQty,
} from '../lib/orderLifecycle';

interface Props {
  data: ErpDataset;
  role: UserRole;
  efficiencyBasis?: EfficiencyBasis;
  cotCapMin?: number;
  onAddPlan: (plan: LineLoadingPlan) => void;
  onUpdatePlan: (plan: LineLoadingPlan) => void;
  onDeletePlan: (id: string) => void;
  preselectedOrderId?: string | null;
  onClearPreselect?: () => void;
}

export const LineLoadingPage: React.FC<Props> = ({
  data,
  role,
  efficiencyBasis = 'HELPER_INCLUSIVE',
  cotCapMin = DEFAULT_COT_CAP_MIN,
  onAddPlan,
  onUpdatePlan,
  onDeletePlan,
  preselectedOrderId,
  onClearPreselect,
}) => {
  const canWrite = isAdminRole(role) || role === 'planner';
  const holidaySet = useMemo(() => new Set(data.holidays.map((h) => h.date)), [data.holidays]);
  const startHorizon = addDaysIso(TODAY_ISO, -4);
  const totalDays = 30;
  const dayDates = useMemo(
    () => Array.from({ length: totalDays }, (_, i) => addDaysIso(startHorizon, i)),
    [startHorizon],
  );

  const approvedOrders = useMemo(
    () => data.orders.filter((o) => data.standards.some((s) => s.order_style_id === o.id && s.status === 'APPROVED')),
    [data.orders, data.standards],
  );

  const activeLines = useMemo(() => data.lines.filter((l) => l.active), [data.lines]);
  const activeShifts = useMemo(() => data.shifts.filter((s) => s.active), [data.shifts]);

  const forecastByPlanId = useMemo(() => {
    const map = new Map<string, PlanLiveForecastResult>();
    const lineMap = new Map(data.lines.map((l) => [l.id, l]));
    const orderMap = new Map(data.orders.map((o) => [o.id, o]));
    const shiftMap = new Map(data.shifts.map((s) => [s.id, s]));
    const stdMap = new Map(data.standards.map((s) => [s.id, s]));

    data.plans.forEach((p) => {
      const line = lineMap.get(p.line_id);
      const ord = orderMap.get(p.order_style_id);
      const shift = shiftMap.get(p.shift_id);
      const std = stdMap.get(p.standard_id) ?? data.standards.find((s) => s.order_style_id === p.order_style_id);
      const smv = std?.smv ?? 18;
      const manpower = line ? effectiveManpower(line.std_operators, line.std_helpers, efficiencyBasis) : 0;
      const workingHours = shift?.net_hours ?? 10;
      const targetEffPct = peakPlanEffByTier(ord?.complexity, smv);
      const learningCurve =
        std?.learning_curve && std.learning_curve.length > 0
          ? std.learning_curve
          : standardPlanningLadder(smv, Boolean(p.is_repeat_style));

      const entries = data.production.filter(
        (prod) => prod.line_id === p.line_id && prod.order_style_id === p.order_style_id,
      );
      let producedQty = 0;
      let lastLogDateIso: string | null = null;
      let hasLogOnAsOfDate = false;
      const byDate = new Map<string, { qty: number; hasFullDay: boolean }>();
      entries.forEach((e) => {
        producedQty += e.good_qty;
        if (!lastLogDateIso || e.date > lastLogDateIso) lastLogDateIso = e.date;
        if (e.date === TODAY_ISO && e.good_qty > 0) hasLogOnAsOfDate = true;
        const cur = byDate.get(e.date) ?? { qty: 0, hasFullDay: false };
        cur.qty += e.good_qty;
        if (e.hour_slot === FULL_DAY_SLOT) cur.hasFullDay = true;
        byDate.set(e.date, cur);
      });

      let completedDaysQty = 0;
      let completedDaysCount = 0;
      byDate.forEach((agg, dateIso) => {
        if (agg.qty > 0 && (dateIso < TODAY_ISO || agg.hasFullDay)) {
          completedDaysQty += agg.qty;
          completedDaysCount++;
        }
      });

      map.set(
        p.id,
        computePlanLiveForecast({
          planQty: p.qty,
          producedQty,
          baselineProjectedEndIso: p.projected_end,
          startDateIso: p.start_date,
          asOfIso: TODAY_ISO,
          exFactoryIso: ord?.ex_factory,
          manpower,
          workingHours,
          targetEffPct,
          smvMin: smv,
          learningCurve,
          feedingTimeMin: p.feeding_time_min ?? 0,
          holidays: holidaySet,
          completedDaysQty,
          completedDaysCount,
          hasLogOnAsOfDate,
          lastLogDateIso,
        }),
      );
    });

    return map;
  }, [data.plans, data.lines, data.orders, data.shifts, data.standards, data.production, holidaySet, efficiencyBasis]);

  const [showModal, setShowModal] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [lineId, setLineId] = useState(activeLines[0]?.id ?? data.lines[0]?.id ?? '');
  const [orderId, setOrderId] = useState(approvedOrders[0]?.id ?? '');
  const [shiftId, setShiftId] = useState(
    activeShifts[0]?.id ?? data.shifts[0]?.id ?? '',
  );
  const [startDate, setStartDate] = useState(TODAY_ISO);
  const [qty, setQty] = useState(approvedOrders[0]?.qty ?? 10000);
  const [allowOverAllocation, setAllowOverAllocation] = useState(false);
  const [allowOverlap, setAllowOverlap] = useState(false);
  const [isRepeatStyle, setIsRepeatStyle] = useState(false);
  const [changeoverType, setChangeoverType] = useState<ChangeoverType>('STANDARD');
  const [prevBalanceQty, setPrevBalanceQty] = useState(0);
  const [prevDailyOutput, setPrevDailyOutput] = useState(800);
  const [wipAutoSourceLabel, setWipAutoSourceLabel] = useState<string | null>(null);

  // Sync lineId & shiftId when master data loads asynchronously or records are deleted
  useEffect(() => {
    const linePool = activeLines.length > 0 ? activeLines : data.lines;
    if (linePool.length > 0 && !data.lines.some((l) => l.id === lineId)) {
      setLineId(linePool[0].id);
    }
  }, [activeLines, data.lines, lineId]);

  useEffect(() => {
    const shiftPool = activeShifts.length > 0 ? activeShifts : data.shifts;
    if (shiftPool.length > 0 && !data.shifts.some((s) => s.id === shiftId)) {
      setShiftId(shiftPool[0].id);
    }
  }, [activeShifts, data.shifts, shiftId]);

  const pickFirstFreeLineId = (targetStartIso: string) => {
    const linePool = activeLines.length > 0 ? activeLines : data.lines;
    const freeLine = linePool.find(
      (l) => !data.plans.some((p) => p.line_id === l.id && p.projected_end >= targetStartIso),
    );
    return freeLine?.id ?? linePool[0]?.id ?? '';
  };

  // Keep selected orderId valid as approved styles change or when routed from Orders/Capacity page
  useEffect(() => {
    if (preselectedOrderId) {
      const target = approvedOrders.find((o) => o.id === preselectedOrderId);
      if (target) {
        const alloc = getOrderAllocationSummary(target.id, target.qty, data.plans, data.lines, data.production);
        setEditingPlanId(null);
        setOrderId(target.id);
        setLineId(pickFirstFreeLineId(TODAY_ISO));
        setStartDate(TODAY_ISO);
        setQty(alloc.remainingQty > 0 ? alloc.remainingQty : target.qty);
        setPrevBalanceQty(0);
        setWipAutoSourceLabel(null);
        setAllowOverAllocation(false);
        setAllowOverlap(false);
        setShowModal(true);
      }
      onClearPreselect?.();
      return;
    }
    if (approvedOrders.length > 0 && !approvedOrders.some((o) => o.id === orderId)) {
      const first = approvedOrders[0];
      const alloc = getOrderAllocationSummary(first.id, first.qty, data.plans, data.lines, data.production);
      setOrderId(first.id);
      setQty(alloc.remainingQty > 0 ? alloc.remainingQty : first.qty);
    }
  }, [preselectedOrderId, approvedOrders, orderId, data.plans, data.lines, data.production, onClearPreselect]);

  const selectedShift = data.shifts.find((s) => s.id === shiftId);
  const selectedLine = data.lines.find((l) => l.id === lineId);
  const selectedOrder = approvedOrders.find((o) => o.id === orderId);
  const selectedStd = data.standards.find((s) => s.order_style_id === orderId && s.status === 'APPROVED');
  const blockedDraftCount = data.orders.length - approvedOrders.length;

  const plansExcludingEditing = useMemo(
    () => (editingPlanId ? data.plans.filter((p) => p.id !== editingPlanId) : data.plans),
    [data.plans, editingPlanId],
  );

  // Latest active end date per line (on or after planned start date) for Free / Busy badges
  const lineBusyUntilById = useMemo(() => {
    const map = new Map<string, string>();
    plansExcludingEditing.forEach((p) => {
      if (p.projected_end >= startDate) {
        const existing = map.get(p.line_id);
        if (!existing || p.projected_end > existing) {
          map.set(p.line_id, p.projected_end);
        }
      }
    });
    return map;
  }, [plansExcludingEditing, startDate]);

  const selectedAlloc = useMemo(
    () =>
      selectedOrder
        ? getOrderAllocationSummary(
            selectedOrder.id,
            selectedOrder.qty,
            plansExcludingEditing,
            data.lines,
            data.production,
          )
        : null,
    [selectedOrder, plansExcludingEditing, data.lines, data.production],
  );
  const willOverAllocate = Boolean(selectedAlloc && qty > Math.max(0, selectedAlloc.remainingQty));
  const preProdBlockers = useMemo(
    () =>
      selectedOrder
        ? getOrderPreProductionBlockers(selectedOrder.id, data.riskAnalysis, data.taMilestones)
        : null,
    [selectedOrder, data.riskAnalysis, data.taMilestones],
  );
  const selectedShippedQty = useMemo(
    () => (selectedOrder ? sumOrderShippedQty(selectedOrder.id, data.wipLogs) : 0),
    [selectedOrder, data.wipLogs],
  );

  // Auto-pull 75% WIP rule values from the previous plan on the selected line
  const autoPrevWip = useMemo(() => {
    const candidates = plansExcludingEditing
      .filter((p) => p.line_id === lineId && p.start_date <= startDate)
      .sort((a, b) => b.projected_end.localeCompare(a.projected_end));
    const prevPlan = candidates[0];
    if (!prevPlan) return null;

    const prevOrd = data.orders.find((o) => o.id === prevPlan.order_style_id);
    const prevLine = data.lines.find((l) => l.id === prevPlan.line_id);
    const prevShift = data.shifts.find((sh) => sh.id === prevPlan.shift_id);
    const prevStd = data.standards.find((s) => s.order_style_id === prevPlan.order_style_id);

    const prevLogs = data.production.filter(
      (pr) => pr.line_id === prevPlan.line_id && pr.order_style_id === prevPlan.order_style_id,
    );
    const totalLogged = prevLogs.reduce((s, pr) => s + pr.good_qty, 0);
    const balanceQty = Math.max(0, prevPlan.qty - totalLogged);

    // Average daily output from logged days, or fall back to steady peak daily target
    const uniqueDays = new Set(prevLogs.map((pr) => pr.date)).size;
    const avgLoggedDaily = uniqueDays > 0 ? Math.round(totalLogged / uniqueDays) : 0;
    const smv = prevStd?.smv ?? 18;
    const peakTarget =
      prevLine && prevShift
        ? dailyTarget(
            effectiveManpower(prevLine.std_operators, prevLine.std_helpers, efficiencyBasis),
            prevShift.net_hours,
            peakPlanEffByTier(prevOrd?.complexity, smv),
            100,
            smv,
          )
        : 800;

    const dailyOutput = avgLoggedDaily > 0 ? avgLoggedDaily : Math.max(1, peakTarget);
    const isUnstartedOverlap = totalLogged === 0 && prevPlan.projected_end >= startDate;

    return {
      styleId: prevOrd?.style_id ?? 'Prev Style',
      projectedEnd: prevPlan.projected_end,
      balanceQty,
      dailyOutput,
      balancePct: Math.round((balanceQty / dailyOutput) * 100),
      fromLogs: avgLoggedDaily > 0,
      isUnstartedOverlap,
    };
  }, [plansExcludingEditing, lineId, startDate, data.orders, data.lines, data.shifts, data.standards, data.production, efficiencyBasis]);

  const applyAutoWip = () => {
    if (!autoPrevWip) {
      setPrevBalanceQty(0);
      setWipAutoSourceLabel(null);
      return;
    }
    setPrevBalanceQty(autoPrevWip.balanceQty);
    setPrevDailyOutput(autoPrevWip.dailyOutput);
    setWipAutoSourceLabel(
      `${autoPrevWip.styleId} (${autoPrevWip.fromLogs ? 'avg logged' : 'peak target'})`,
    );
  };

  // Auto-check if this style ran on this line within the last 6 weeks (42 days)
  const autoRepeatDetected = useMemo(() => {
    const prior = plansExcludingEditing.find((p) => p.line_id === lineId && p.order_style_id === orderId);
    return prior ? isRepeatStyleWithin6Weeks(prior.projected_end, startDate) : false;
  }, [plansExcludingEditing, lineId, orderId, startDate]);

  const effectiveRepeat = isRepeatStyle || autoRepeatDetected;
  const activeSmv = selectedStd?.smv ?? 18;
  const peakEff = peakPlanEffByTier(selectedOrder?.complexity, activeSmv);
  const activeLadder = standardPlanningLadder(activeSmv, effectiveRepeat);
  const rawStdFeedMin = Math.round(activeSmv * 20);
  const rawCritFeedMin = Math.round(activeSmv * 24);
  const stdFeedMin = Math.round(lineFeedingTimeMinutes(activeSmv, false, cotCapMin));
  const critFeedMin = Math.round(lineFeedingTimeMinutes(activeSmv, true, cotCapMin));
  const feedingMin = changeoverType === 'EASY_TO_CRITICAL' ? critFeedMin : stdFeedMin;

  const firstDayInfo = useMemo(
    () =>
      resolveNewStyleFirstDay({
        plannedStartIso: startDate,
        previousOrderBalanceQty: prevBalanceQty,
        previousOrderDailyOutput: prevDailyOutput,
        holidays: holidaySet,
      }),
    [startDate, prevBalanceQty, prevDailyOutput, holidaySet],
  );

  const previewRamp = useMemo(() => {
    if (!selectedLine || !selectedShift || !selectedStd) return null;
    return calculateRampUp({
      orderQty: qty,
      manpower: effectiveManpower(selectedLine.std_operators, selectedLine.std_helpers, efficiencyBasis),
      workingHours: selectedShift.net_hours,
      targetEffPct: peakEff,
      smvMin: selectedStd.smv,
      learningCurve: activeLadder,
      startDate: firstDayInfo.effectiveStartIso,
      holidays: holidaySet,
      feedingTimeMin: feedingMin,
    });
  }, [selectedLine, selectedShift, selectedStd, qty, peakEff, activeLadder, firstDayInfo.effectiveStartIso, holidaySet, feedingMin, efficiencyBasis]);

  const capacityBeforeExFactory = useMemo(() => {
    if (!selectedLine || !selectedShift || !selectedStd || !selectedOrder) return 0;
    return planCapacityBeforeExFactoryMin({
      startDate: firstDayInfo.effectiveStartIso,
      exFactory: selectedOrder.ex_factory,
      manpower: effectiveManpower(selectedLine.std_operators, selectedLine.std_helpers, efficiencyBasis),
      workingHours: selectedShift.net_hours,
      targetEffPct: peakEff,
      learningCurve: activeLadder,
      holidays: holidaySet,
      feedingTimeMin: feedingMin,
    });
  }, [selectedLine, selectedShift, selectedStd, selectedOrder, firstDayInfo.effectiveStartIso, peakEff, activeLadder, holidaySet, feedingMin, efficiencyBasis]);

  const previewUtil = useMemo(() => {
    if (!selectedStd || !previewRamp) return 0;
    const req = requiredMinutes(qty, selectedStd.smv);
    const denom = capacityBeforeExFactory > 0 ? capacityBeforeExFactory : previewRamp.effectiveNetCapacityMin;
    return capacityUtilizationPct(req, denom);
  }, [selectedStd, qty, capacityBeforeExFactory, previewRamp]);

  const overlappingPlans = useMemo(() => {
    if (!previewRamp) return [];
    return findOverlappingPlans(
      data.plans,
      lineId,
      firstDayInfo.effectiveStartIso,
      previewRamp.projectedEndDate,
      editingPlanId ?? undefined,
    );
  }, [data.plans, lineId, firstDayInfo.effectiveStartIso, previewRamp, editingPlanId]);

  const nextFreeStartAfterConflicts = useMemo(() => {
    if (overlappingPlans.length === 0) return null;
    const latestEnd = overlappingPlans.reduce(
      (max, p) => (p.projected_end > max ? p.projected_end : max),
      overlappingPlans[0].projected_end,
    );
    let candidate = addDaysIso(latestEnd, 1);
    let guard = 0;
    while (!isWorkingDayIso(candidate, holidaySet) && guard < 30) {
      candidate = addDaysIso(candidate, 1);
      guard++;
    }
    return { latestEnd, nextDate: candidate };
  }, [overlappingPlans, holidaySet]);

  const submitDisableReason = useMemo(() => {
    if (approvedOrders.length === 0) return 'Approve at least one style SMV in IE Standards first.';
    if (preProdBlockers?.isBlocked) return 'Resolve Pre-Production Risk / T&A blockers first.';
    if (willOverAllocate && !allowOverAllocation) return 'Qty exceeds PO balance — adjust qty or allow over-allocation.';
    if (overlappingPlans.length > 0 && !allowOverlap) {
      return `Line ${selectedLine?.code ?? ''} is busy — pick a free line, move start date, or allow overlap.`;
    }
    return null;
  }, [
    approvedOrders.length,
    preProdBlockers?.isBlocked,
    willOverAllocate,
    allowOverAllocation,
    overlappingPlans.length,
    allowOverlap,
    selectedLine?.code,
  ]);

  const openNewPlanModal = () => {
    setEditingPlanId(null);
    setAllowOverAllocation(false);
    setAllowOverlap(false);
    setLineId(pickFirstFreeLineId(TODAY_ISO));
    if (approvedOrders[0]) {
      const alloc = getOrderAllocationSummary(
        approvedOrders[0].id,
        approvedOrders[0].qty,
        data.plans,
        data.lines,
        data.production,
      );
      setOrderId(approvedOrders[0].id);
      setQty(alloc.remainingQty > 0 ? alloc.remainingQty : approvedOrders[0].qty);
    }
    setStartDate(TODAY_ISO);
    setPrevBalanceQty(0);
    setIsRepeatStyle(false);
    setChangeoverType('STANDARD');
    setWipAutoSourceLabel(null);
    setShowModal(true);
  };

  const openEditPlanModal = (p: LineLoadingPlan) => {
    setEditingPlanId(p.id);
    setLineId(p.line_id);
    setOrderId(p.order_style_id);
    setShiftId(p.shift_id);
    setStartDate(p.start_date);
    setQty(p.qty);
    setIsRepeatStyle(Boolean(p.is_repeat_style));
    setChangeoverType(p.changeover_type ?? 'STANDARD');
    setPrevBalanceQty(0);
    setWipAutoSourceLabel(null);
    setAllowOverAllocation(false);
    setAllowOverlap(false);
    setShowModal(true);
  };

  const handleAllocate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLine || !selectedStd || !selectedShift || !previewRamp) return;
    if (preProdBlockers?.isBlocked) return;
    if (willOverAllocate && !allowOverAllocation) return;
    if (overlappingPlans.length > 0 && !allowOverlap) return;

    const payload: LineLoadingPlan = {
      id: editingPlanId ?? `plan-${Date.now()}`,
      line_id: selectedLine.id,
      order_style_id: orderId,
      standard_id: selectedStd.id,
      shift_id: selectedShift.id,
      start_date: firstDayInfo.effectiveStartIso,
      qty,
      projected_end: previewRamp.projectedEndDate,
      utilization_pct: previewUtil,
      is_repeat_style: effectiveRepeat,
      changeover_type: changeoverType,
      feeding_time_min: feedingMin,
      prev_balance_shifted: firstDayInfo.shiftedToNextDay,
    };

    if (editingPlanId) {
      onUpdatePlan(payload);
    } else {
      onAddPlan(payload);
    }
    setEditingPlanId(null);
    setAllowOverAllocation(false);
    setAllowOverlap(false);
    setShowModal(false);
  };

  const handleExportSchedule = () => {
    downloadCsv(`garments_mes_line_loading_${TODAY_ISO}.csv`, [
      ['Line', 'Style', 'PO', 'Shift', 'Ladder Mode', 'Feeding Min', 'Start Date', 'Projected End', 'Forecast End', 'Slippage Days', 'Ex-Factory', 'Utilization %'],
      ...data.plans.map((p) => {
        const line = data.lines.find((l) => l.id === p.line_id);
        const ord = data.orders.find((o) => o.id === p.order_style_id);
        const shift = data.shifts.find((s) => s.id === p.shift_id);
        const fc = forecastByPlanId.get(p.id);
        return [
          `Line ${line?.code ?? ''}`,
          ord?.style_id ?? '',
          ord?.po_no ?? '',
          shift?.name ?? '',
          p.is_repeat_style ? 'Repeat (<=6 wks)' : 'New Style',
          p.feeding_time_min ?? 0,
          p.start_date,
          p.projected_end,
          fc?.forecastEndIso ?? p.projected_end,
          fc?.slippageDays ?? 0,
          ord?.ex_factory ?? '',
          p.utilization_pct.toFixed(2),
        ];
      }),
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Visual Schedule</div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Line Loading Gantt Chart</h2>
          <p className="text-xs text-slate-500">
            Peak Eff% (65/55/50) · New vs Repeat Style Ladder (≤6 wks) · 75% WIP 1st-Day Rule · Feeding Time (SMV×20 + 20% Critical) · Friday skip.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportSchedule}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" /> Export Schedule
          </button>
          {canWrite && (
            <button
              onClick={openNewPlanModal}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white shadow-sm hover:bg-[#06636D]"
            >
              <Plus className="h-4 w-4" /> Allocate Approved Style
            </button>
          )}
        </div>
      </div>

      {blockedDraftCount > 0 && (
        <div className="flex items-center gap-2.5 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            <strong>Approved-SMV Gate Active:</strong>{' '}
            {blockedDraftCount === 1
              ? '1 style remains in DRAFT status and cannot be allocated until approved in IE Standards.'
              : `${blockedDraftCount} styles remain in DRAFT status and cannot be allocated until approved in IE Standards.`}
          </span>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[11px] font-medium text-slate-600">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded bg-[#087F8C]" /> Planned / High Load</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded bg-emerald-500" /> Open Capacity (&lt;85%)</span>
        <span className="flex items-center gap-1.5"><span className="cot-hatch inline-block h-2.5 w-4 rounded border border-amber-500" /> Line Feeding / COT</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded bg-red-600" /> Overbooked (&gt;100%) / Late</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded border border-dashed border-amber-600 bg-amber-400/35" /> Forecast Slip (&gt; Plan End)</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded bg-slate-200" /> Friday / Holiday Off</span>
      </div>

      {/* Gantt Grid */}
      <div className="erp-scroll overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="min-w-[1060px]">
          {/* Month Group Row */}
          {(() => {
            const monthGroups: { key: string; label: string; span: number }[] = [];
            dayDates.forEach((d) => {
              const key = d.slice(0, 7);
              const last = monthGroups[monthGroups.length - 1];
              if (last && last.key === key) {
                last.span += 1;
              } else {
                const label = new Date(`${d}T12:00:00Z`).toLocaleString('en-US', {
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'UTC',
                });
                monthGroups.push({ key, label, span: 1 });
              }
            });
            return (
              <div
                className="grid border-b border-slate-200 bg-slate-100/80"
                style={{ gridTemplateColumns: `110px repeat(${totalDays}, minmax(30px, 1fr))` }}
              >
                <div className="px-3 py-1 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  Month
                </div>
                {monthGroups.map((mg, idx) => (
                  <div
                    key={mg.key}
                    className={`py-1 px-2 text-[10px] font-bold uppercase tracking-wider text-slate-600 ${
                      idx > 0 ? 'border-l-2 border-slate-300' : 'border-l border-slate-200'
                    }`}
                    style={{ gridColumn: `span ${mg.span} / span ${mg.span}` }}
                  >
                    {mg.label}
                  </div>
                ))}
              </div>
            );
          })()}

          <div className="grid border-b border-slate-200 bg-slate-50" style={{ gridTemplateColumns: `110px repeat(${totalDays}, minmax(30px, 1fr))` }}>
            <div className="px-3 py-2 text-[10px] font-bold uppercase text-slate-500">Line / M</div>
            {dayDates.map((d, idx) => {
              const off = !isWorkingDayIso(d, holidaySet);
              const isToday = d === TODAY_ISO;
              const isMonthStart = idx > 0 && d.endsWith('-01');
              const weekday = ['S', 'M', 'T', 'W', 'T', 'F', 'S'][new Date(`${d}T12:00:00Z`).getUTCDay()];
              return (
                <div
                  key={d}
                  className={`py-1.5 text-center text-[10px] ${
                    isMonthStart ? 'border-l-2 border-slate-300' : 'border-l border-slate-100'
                  } ${
                    isToday ? 'bg-red-50 font-extrabold text-red-600' : off ? 'bg-slate-200/70 text-slate-400' : 'text-slate-600'
                  }`}
                >
                  <div>{weekday}</div>
                  <div className="tnum">{d.slice(8)}</div>
                </div>
              );
            })}
          </div>

          {data.lines.map((line) => {
            const linePlans = [...data.plans.filter((p) => p.line_id === line.id)].sort((a, b) =>
              a.start_date.localeCompare(b.start_date),
            );
            // Assign non-overlapping vertical tracks so parallel plans stack cleanly
            const trackEndDates: string[] = [];
            const placedPlans = linePlans.map((plan) => {
              const fc = forecastByPlanId.get(plan.id);
              const visualEnd =
                fc && fc.forecastEndIso > plan.projected_end ? fc.forecastEndIso : plan.projected_end;
              let track = trackEndDates.findIndex((end) => end < plan.start_date);
              if (track === -1) {
                track = trackEndDates.length;
                trackEndDates.push(visualEnd);
              } else {
                trackEndDates[track] = visualEnd;
              }
              return { plan, track };
            });
            const rowHeightPx = Math.max(64, 16 + trackEndDates.length * 42);
            const todayCol = daysDiffIso(startHorizon, TODAY_ISO);
            return (
              <div
                key={line.id}
                className="relative grid border-b border-slate-100 last:border-b-0"
                style={{
                  gridTemplateColumns: `110px repeat(${totalDays}, minmax(30px, 1fr))`,
                  height: `${rowHeightPx}px`,
                }}
              >
                <div className="flex flex-col justify-center border-r border-slate-200 px-3">
                  <span className="text-xs font-bold text-slate-900">Line {line.code}</span>
                  <span className="tnum text-[10px] text-slate-500">
                    {line.std_operators}+{line.std_helpers} = {directManpower(line.std_operators, line.std_helpers)}M
                  </span>
                </div>

                {dayDates.map((d, idx) => {
                  const off = !isWorkingDayIso(d, holidaySet);
                  const isMonthStart = idx > 0 && d.endsWith('-01');
                  return (
                    <div
                      key={d}
                      className={`${
                        isMonthStart ? 'border-l-2 border-slate-300' : 'border-l border-slate-100'
                      } ${off ? 'bg-slate-100/90' : ''}`}
                    />
                  );
                })}

                {todayCol >= 0 && todayCol < totalDays && (
                  <div
                    className="pointer-events-none absolute inset-y-0 w-0.5 bg-red-500/80"
                    style={{ left: `calc(110px + (100% - 110px) * ${(todayCol + 0.5) / totalDays})` }}
                  />
                )}

                {placedPlans.map(({ plan, track }) => {
                  const startIdx = Math.max(0, daysDiffIso(startHorizon, plan.start_date));
                  const endIdx = Math.min(totalDays - 1, daysDiffIso(startHorizon, plan.projected_end));
                  const span = Math.max(1, endIdx - startIdx + 1);
                  const order = data.orders.find((o) => o.id === plan.order_style_id);
                  const fc = forecastByPlanId.get(plan.id);
                  const hasSlip = Boolean(fc && fc.forecastEndIso > plan.projected_end && fc.paceSource !== 'COMPLETED');
                  const fcEndIdx = fc ? Math.min(totalDays - 1, daysDiffIso(startHorizon, fc.forecastEndIso)) : endIdx;
                  const slipStartIdx = endIdx + 1;
                  const slipSpan = hasSlip && fcEndIdx >= slipStartIdx ? fcEndIdx - slipStartIdx + 1 : 0;
                  const isLate = Boolean(order && plan.projected_end > order.ex_factory);
                  const isForecastLate = Boolean(fc?.isLateForecast);
                  const isOver = plan.utilization_pct > 100;
                  const barBg = isLate || isForecastLate || isOver ? 'bg-red-600' : plan.utilization_pct < 85 ? 'bg-emerald-500' : 'bg-[#087F8C]';
                  const fcHint = fc
                    ? ` · Forecast ${fc.forecastEndIso}${fc.slippageDays > 0 ? ` (+${fc.slippageDays}d)` : fc.slippageDays < 0 ? ` (${fc.slippageDays}d)` : ''} · Rem ${fmtInt(fc.remainingQty)} pcs`
                    : '';
                  return (
                    <React.Fragment key={plan.id}>
                      <div
                        title={`${order?.style_id} · Plan ${plan.start_date} → ${plan.projected_end}${fcHint} · Feed ${plan.feeding_time_min ?? 0}m · Util ${fmtPct(plan.utilization_pct)}`}
                        className={`absolute flex h-8 items-center overflow-hidden rounded-lg text-[11px] font-bold text-white shadow ${
                          isLate || isForecastLate || isOver ? 'ring-2 ring-red-600 ring-offset-1' : ''
                        }`}
                        style={{
                          top: `${12 + track * 40}px`,
                          left: `calc(110px + (100% - 110px) * ${startIdx / totalDays})`,
                          width: `calc((100% - 110px) * ${span / totalDays})`,
                        }}
                      >
                        <div className="cot-hatch h-full w-3.5 shrink-0 border-r border-amber-500" />
                        <div className={`flex h-full flex-1 items-center truncate px-2 ${barBg}`}>
                          {order?.style_id} {plan.is_repeat_style ? '(R)' : ''} · {fmtPct(plan.utilization_pct, 0)}
                          {fc && fc.slippageDays > 0 ? ` · +${fc.slippageDays}d` : ''}
                        </div>
                      </div>
                      {slipSpan > 0 && fc && (
                        <div
                          title={`Live Forecast Slippage: Plan ${plan.projected_end} → Forecast ${fc.forecastEndIso} (+${fc.slippageDays}d)`}
                          className={`absolute flex h-8 items-center justify-center overflow-hidden rounded-r-lg border border-dashed text-[10px] font-extrabold ${
                            isForecastLate
                              ? 'border-red-600 bg-red-500/25 text-red-800'
                              : 'border-amber-600 bg-amber-400/30 text-amber-900'
                          }`}
                          style={{
                            top: `${12 + track * 40}px`,
                            left: `calc(110px + (100% - 110px) * ${slipStartIdx / totalDays})`,
                            width: `calc((100% - 110px) * ${slipSpan / totalDays})`,
                          }}
                        >
                          +{fc.slippageDays}d
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Plan Table */}
      <div className="erp-scroll overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="whitespace-nowrap px-3.5 py-3">Line</th>
              <th className="whitespace-nowrap px-3.5 py-3">Style / PO</th>
              <th className="whitespace-nowrap px-3.5 py-3">Ladder &amp; Feeding</th>
              <th className="whitespace-nowrap px-3.5 py-3">Shift</th>
              <th className="whitespace-nowrap px-3.5 py-3">Start → End</th>
              <th className="whitespace-nowrap px-3.5 py-3">Ex-Factory</th>
              <th className="whitespace-nowrap px-3.5 py-3">Utilization</th>
              <th className="whitespace-nowrap px-3.5 py-3">Status</th>
              {canWrite && <th className="whitespace-nowrap px-3.5 py-3 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[...data.plans]
              .sort((a, b) => {
                const lineA = data.lines.find((l) => l.id === a.line_id)?.code ?? '';
                const lineB = data.lines.find((l) => l.id === b.line_id)?.code ?? '';
                const cmp = lineA.localeCompare(lineB, undefined, { numeric: true });
                return cmp !== 0 ? cmp : a.start_date.localeCompare(b.start_date);
              })
              .map((p) => {
              const line = data.lines.find((l) => l.id === p.line_id);
              const ord = data.orders.find((o) => o.id === p.order_style_id);
              const shift = data.shifts.find((s) => s.id === p.shift_id);
              const fc = forecastByPlanId.get(p.id);
              const isLate = Boolean(ord && p.projected_end > ord.ex_factory);
              const isForecastLate = Boolean(fc?.isLateForecast);
              const isOver = p.utilization_pct > 100;
              const maxAllowedFeed =
                p.changeover_type === 'EASY_TO_CRITICAL' ? Math.round(cotCapMin * 1.2) : cotCapMin;
              const isFeedOverCap = (p.feeding_time_min ?? 0) > maxAllowedFeed;
              return (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-3.5 py-3 font-bold text-slate-900">Line {line?.code}</td>
                  <td className="whitespace-nowrap px-3.5 py-3">
                    <span className="font-bold text-slate-900">{ord?.style_id}</span>{' '}
                    <span className="font-mono text-[11px] text-teal-700">{ord?.po_no}</span>
                    {p.prev_balance_shifted && (
                      <div className="text-[10px] font-semibold text-amber-700">75% WIP Rule: Day 1 Shifted</div>
                    )}
                    {fc && fc.producedQty > 0 && (
                      <div className="tnum text-[10px] text-slate-500">
                        Rem: {fmtInt(fc.remainingQty)} pcs
                        {fc.actualDailyAvg !== null ? ` · Pace: ${fmtInt(Math.round(fc.actualDailyAvg))}/d` : ''}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3.5 py-3 text-[11px]">
                    <div className="font-semibold text-slate-800">
                      {p.is_repeat_style ? 'Repeat (≤6 wks)' : 'New Style'}
                    </div>
                    <div className={`tnum ${isFeedOverCap ? 'text-amber-700' : 'text-slate-500'}`}>
                      Feed: <strong>{p.feeding_time_min ?? 0}m</strong>
                      {p.changeover_type === 'EASY_TO_CRITICAL' ? ' (+20% Crit)' : ''}
                    </div>
                    {isFeedOverCap && (
                      <div className="text-[10px] font-semibold text-amber-700">
                        Exceeds {maxAllowedFeed}m cap — edit &amp; save
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3.5 py-3">{shift?.name}</td>
                  <td className="tnum whitespace-nowrap px-3.5 py-3">
                    <div>{p.start_date}</div>
                    <div className="font-semibold text-slate-900">Plan → {p.projected_end}</div>
                    {fc && fc.forecastEndIso !== p.projected_end && (
                      <div className={`text-[10px] font-bold ${isForecastLate ? 'text-red-600' : fc.slippageDays > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        Live → {fc.forecastEndIso} ({fc.slippageDays > 0 ? `+${fc.slippageDays}d` : `${fc.slippageDays}d`})
                      </div>
                    )}
                  </td>
                  <td className={`tnum whitespace-nowrap px-3.5 py-3 ${isLate || isForecastLate ? 'font-bold text-red-600' : ''}`}>{ord?.ex_factory}</td>
                  <td className="tnum whitespace-nowrap px-3.5 py-3 font-bold">{fmtPct(p.utilization_pct)}</td>
                  <td className="whitespace-nowrap px-3.5 py-3">
                    <StatusBadge
                      label={
                        fc?.paceSource === 'COMPLETED'
                          ? 'Done'
                          : isOver
                            ? 'Overbooked'
                            : isLate
                              ? 'Late vs Ex-F'
                              : isForecastLate
                                ? 'Forecast Late'
                                : fc?.isBehindPlan
                                  ? `Slip +${fc.slippageDays}d`
                                  : 'On Track'
                      }
                      tone={
                        fc?.paceSource === 'COMPLETED'
                          ? 'success'
                          : isOver || isLate || isForecastLate
                            ? 'danger'
                            : fc?.isBehindPlan
                              ? 'warning'
                              : 'success'
                      }
                    />
                  </td>
                  {canWrite && (
                    <td className="whitespace-nowrap px-3.5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openEditPlanModal(p)}
                        className="mr-1 inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                        title="Edit plan"
                        aria-label="Edit plan"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePlan(p.id)}
                        className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded border border-slate-200 text-red-600 hover:bg-red-50"
                        title="Remove plan"
                        aria-label="Remove plan"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Allocate / Edit Modal with Production & Planning Dept Standards */}
      {showModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleAllocate}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
          >
            {/* Sticky Header */}
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingPlanId ? 'Edit Line Loading Plan' : 'Allocate Approved Style (Planning SOP Engine)'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Factory COT cap: {cotCapMin} min · Default shift synced with Capacity Planner
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingPlanId(null);
                  setShowModal(false);
                }}
                aria-label="Close modal"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-3.5 overflow-y-auto px-6 py-4">
              {selectedShift && selectedShift.net_hours > 10 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                  <strong>Compliance Warning:</strong> {selectedShift.net_hours}h/day exceeds Bangladesh Labour Act standard 10h/day (8h base + 2h OT).
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">Sewing Line</span>
                  <select
                    value={lineId}
                    onChange={(e) => {
                      setLineId(e.target.value);
                      setAllowOverlap(false);
                      setPrevBalanceQty(0);
                      setWipAutoSourceLabel(null);
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                  >
                    {data.lines
                      .filter((l) => l.active || l.id === lineId)
                      .map((l) => {
                        const busyUntil = lineBusyUntilById.get(l.id);
                        return (
                          <option key={l.id} value={l.id}>
                            Line {l.code} ({directManpower(l.std_operators, l.std_helpers)}M)
                            {!l.active ? ' [Inactive]' : busyUntil ? ` — Busy until ${busyUntil}` : ' — Free'}
                          </option>
                        );
                      })}
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Approved Style</span>
                  <select
                    value={orderId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setOrderId(nextId);
                      setAllowOverAllocation(false);
                      const ord = approvedOrders.find((o) => o.id === nextId);
                      if (ord) {
                        const alloc = getOrderAllocationSummary(ord.id, ord.qty, data.plans, data.lines, data.production);
                        setQty(alloc.remainingQty > 0 ? alloc.remainingQty : ord.qty);
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                  >
                    {approvedOrders.map((o) => {
                      const alloc = getOrderAllocationSummary(o.id, o.qty, data.plans, data.lines, data.production);
                      return (
                        <option key={o.id} value={o.id}>
                          {o.style_id} ({o.po_no}) — {fmtInt(Math.max(0, alloc.remainingQty))} left
                        </option>
                      );
                    })}
                  </select>
                </label>
                <label className="block sm:col-span-2">
                  <span className="font-semibold text-slate-700">Shift</span>
                  <select value={shiftId} onChange={(e) => setShiftId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2">
                    {data.shifts
                      .filter((s) => s.active || s.id === shiftId)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.net_hours}h net, {s.break_min}m break){!s.active ? ' [Inactive]' : ''}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Planned Start Date</span>
                  <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" required />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Order Qty (pcs)</span>
                  <input type="number" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" required />
                </label>

                {/* Auto 75% WIP First-Day Rule pull & inputs */}
                <div className="rounded-xl border border-teal-100 bg-teal-50/50 p-3 sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-teal-900">
                      <strong>75% WIP First-Day Rule:</strong>{' '}
                      {autoPrevWip ? (
                        autoPrevWip.isUnstartedOverlap ? (
                          <span className="text-amber-900">
                            <strong>{autoPrevWip.styleId}</strong> on Line {selectedLine?.code} has not started yet (ends {autoPrevWip.projectedEnd}). Pick a free line or start after {autoPrevWip.projectedEnd} instead of pulling WIP.
                          </span>
                        ) : (
                          <span>
                            Prev on Line {selectedLine?.code}: <strong>{autoPrevWip.styleId}</strong> · bal{' '}
                            <strong className="tnum">{fmtInt(autoPrevWip.balanceQty)}</strong> /{' '}
                            <strong className="tnum">{fmtInt(autoPrevWip.dailyOutput)}</strong>/d ({autoPrevWip.balancePct}%)
                            {wipAutoSourceLabel && <span className="ml-1 text-teal-700">✓ Applied</span>}
                          </span>
                        )
                      ) : (
                        <span className="text-slate-600">No earlier active plan on Line {selectedLine?.code} — clear to start Day 1.</span>
                      )}
                    </div>
                    {autoPrevWip && !autoPrevWip.isUnstartedOverlap && (
                      <button
                        type="button"
                        onClick={applyAutoWip}
                        className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-teal-300 bg-white px-2.5 text-[10px] font-bold text-teal-800 hover:bg-teal-50"
                      >
                        <RefreshCw className="h-3 w-3" /> Pull Auto WIP
                      </button>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-semibold text-slate-700">Prev. Order WIP Balance</span>
                      <input
                        type="number"
                        min={0}
                        value={prevBalanceQty}
                        onChange={(e) => {
                          setPrevBalanceQty(Number(e.target.value));
                          setWipAutoSourceLabel(null);
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-slate-700">Prev. Order Daily Output</span>
                      <input
                        type="number"
                        min={1}
                        value={prevDailyOutput}
                        onChange={(e) => {
                          setPrevDailyOutput(Number(e.target.value));
                          setWipAutoSourceLabel(null);
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                      />
                    </label>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 pt-0.5 font-semibold text-slate-700 sm:col-span-2">
                  <input type="checkbox" checked={effectiveRepeat} onChange={(e) => setIsRepeatStyle(e.target.checked)} className="h-4 w-4 accent-[#087F8C]" />
                  Repeat Style on same line within 6 weeks {autoRepeatDetected && <span className="text-teal-700">(Auto-detected!)</span>}
                </label>

                <label className="block sm:col-span-2">
                  <span className="font-semibold text-slate-700">Changeover Complexity (Feeding Time)</span>
                  <select value={changeoverType} onChange={(e) => setChangeoverType(e.target.value as ChangeoverType)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <option value="STANDARD">
                      Standard Changeover — {stdFeedMin} min{stdFeedMin < rawStdFeedMin ? ` (capped from SMV×20 = ${rawStdFeedMin}m)` : ' (SMV × 20)'}
                    </option>
                    <option value="EASY_TO_CRITICAL">
                      Easy → Critical (+20% setup) — {critFeedMin} min{critFeedMin < rawCritFeedMin ? ` (capped from SMV×24 = ${rawCritFeedMin}m)` : ' (SMV × 24)'}
                    </option>
                  </select>
                </label>
              </div>

              {/* Remaining Qty / Over-Allocation Guard */}
              {selectedAlloc && selectedOrder && (
                <div className={`rounded-xl border p-3 text-[11px] ${willOverAllocate ? 'border-red-200 bg-red-50 text-red-900' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                  <div className="flex flex-wrap justify-between gap-2 font-semibold">
                    <span>Order Qty: {fmtInt(selectedOrder.qty)} pcs</span>
                    <span>Allocated: {fmtInt(selectedAlloc.allocatedQty)} pcs</span>
                    <span className={selectedAlloc.remainingQty <= 0 ? 'text-amber-700' : 'text-emerald-700'}>
                      Remaining: {fmtInt(Math.max(0, selectedAlloc.remainingQty))} pcs
                    </span>
                  </div>
                  {willOverAllocate && (
                    <label className="mt-2 flex cursor-pointer items-center gap-2 font-semibold text-red-800">
                      <input
                        type="checkbox"
                        checked={allowOverAllocation}
                        onChange={(e) => setAllowOverAllocation(e.target.checked)}
                        className="h-4 w-4 accent-red-600"
                      />
                      Qty exceeds remaining PO balance by {fmtInt(qty - Math.max(0, selectedAlloc.remainingQty))} pcs — allow intentional buffer / over-allocation
                    </label>
                  )}
                </div>
              )}

              {/* Line Date Overlap Conflict Guard */}
              {overlappingPlans.length > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-950">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold">
                      Line Schedule Conflict on Line {selectedLine?.code}:
                    </div>
                    {nextFreeStartAfterConflicts && (
                      <button
                        type="button"
                        onClick={() => {
                          setStartDate(nextFreeStartAfterConflicts.nextDate);
                          setAllowOverlap(false);
                          setPrevBalanceQty(0);
                          setWipAutoSourceLabel(null);
                        }}
                        className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-amber-400 bg-white px-2.5 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                      >
                        <Calendar className="h-3 w-3" /> Start After {nextFreeStartAfterConflicts.latestEnd} ({nextFreeStartAfterConflicts.nextDate})
                      </button>
                    )}
                  </div>
                  <div className="mt-1 space-y-0.5">
                    {overlappingPlans.map((op) => {
                      const confOrd = data.orders.find((o) => o.id === op.order_style_id);
                      return (
                        <div key={op.id}>
                          • <strong>{confOrd?.style_id ?? 'Style'}</strong> ({op.start_date} → {op.projected_end})
                        </div>
                      );
                    })}
                  </div>
                  <label className="mt-2 flex cursor-pointer items-center gap-2 font-semibold text-amber-900">
                    <input
                      type="checkbox"
                      checked={allowOverlap}
                      onChange={(e) => setAllowOverlap(e.target.checked)}
                      className="h-4 w-4 accent-amber-600"
                    />
                    Allow parallel overlap on this line
                  </label>
                </div>
              )}

              {/* Pre-Production Risk & Delayed T&A Hard Gate */}
              {preProdBlockers?.isBlocked && (
                <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-[11px] text-red-950">
                  <div className="flex items-center gap-1.5 font-bold text-red-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Line Allocation Blocked — Pre-Production Gates Unresolved
                  </div>
                  {preProdBlockers.riskGates.length > 0 && (
                    <div className="mt-1">
                      <strong>Red Risk Gates:</strong> {preProdBlockers.riskGates.join(', ')}
                    </div>
                  )}
                  {preProdBlockers.delayedMilestones.length > 0 && (
                    <div className="mt-0.5">
                      <strong>Delayed T&amp;A Milestones:</strong> {preProdBlockers.delayedMilestones.join(', ')}
                    </div>
                  )}
                  <div className="mt-1 text-[10px] font-medium text-red-700">
                    Resolve all RISK items and DELAYED milestones in <strong>Risk, T&amp;A &amp; Samples</strong> before loading this style onto a sewing line.
                  </div>
                </div>
              )}

              {/* Live SOP Engine Summary */}
              <div className="rounded-xl bg-[#162238] p-3.5 text-[11px] text-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>Peak Plan Eff (SMV {activeSmv}m): <strong className="text-cyan-300">{peakEff}%</strong></span>
                  <span>Ladder: <strong className="text-cyan-300">[{activeLadder.join('/')}]%</strong></span>
                  <span>Feeding: <strong className="text-amber-300">{feedingMin} min</strong></span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-1.5">
                  <span>
                    True Utilization vs Ex-F ({selectedOrder?.ex_factory ?? '—'}):{' '}
                    <strong className={previewUtil > 100 ? 'text-red-300' : 'text-emerald-300'}>
                      {fmtPct(previewUtil)}
                    </strong>
                  </span>
                  {capacityBeforeExFactory > 0 && (
                    <span className="text-[10px] text-slate-300">
                      Req {fmtInt(requiredMinutes(qty, activeSmv))}m / Cap {fmtInt(capacityBeforeExFactory)}m
                    </span>
                  )}
                </div>
                <div className="mt-1.5 border-t border-white/10 pt-1.5">
                  {firstDayInfo.shiftedToNextDay ? (
                    <span className="text-amber-300">
                      <strong>75% WIP Rule Triggered:</strong> Day 1 shifted from {startDate} → <strong>{firstDayInfo.effectiveStartIso}</strong>
                    </span>
                  ) : (
                    <span>Effective Day 1: <strong>{firstDayInfo.effectiveStartIso}</strong></span>
                  )}
                  {previewRamp && (
                    <span className="ml-2 text-emerald-300">
                      · {previewRamp.workingDaysRequired} wd (Ends {previewRamp.projectedEndDate}, Day 1: {fmtInt(previewRamp.schedule[0]?.plannedPcs ?? 0)} pcs
                      {feedingMin > 0 ? ` · net ${fmtNum((previewRamp.schedule[0]?.availableMin ?? 0) / 60, 1)}h after ${feedingMin}m COT` : ''})
                    </span>
                  )}
                </div>
                <div className="mt-1 text-[10px] text-slate-300">
                  Order Status will auto-update to{' '}
                  <strong className="text-emerald-300">
                    {selectedOrder && canOrderBeCompleted(selectedOrder.qty, selectedShippedQty)
                      ? 'Completed'
                      : (selectedAlloc?.producedQty ?? 0) > 0
                        ? 'Running'
                        : 'Planned'}
                  </strong>{' '}
                  on save.
                </div>
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 px-6 py-3.5">
              <div className="text-[11px] font-medium text-amber-800">
                {submitDisableReason ? (
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    {submitDisableReason}
                  </span>
                ) : (
                  <span className="text-emerald-700">Ready to save plan.</span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlanId(null);
                    setShowModal(false);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(submitDisableReason)}
                  className="rounded-lg bg-[#087F8C] px-4 py-2 text-xs font-bold text-white hover:bg-[#06636D] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {editingPlanId ? 'Update Plan' : 'Create Plan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
