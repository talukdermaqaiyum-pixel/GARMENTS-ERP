/**
 * Pure Industrial Engineering & Planning Department Formula Engine
 * Implements TRD v1.1 Section 3 + Production & Planning Department Standards:
 *  - Peak Plan Efficiency by SMV range (4.5-14: 65%, 14.01-20: 55%, >20: 50%)
 *  - New Style Planning Ladder (SMV-tiered % of Peak Plan Target)
 *  - Repeat Style Planning Ladder (same line within 6 weeks / 42 days)
 *  - First Day of New Style 75% WIP Rule (prev balance > 75% daily output -> next working day)
 *  - Line Feeding Time = Total SMV * 20 (+20% machine setup for Easy -> Critical changeover)
 *  - Monthly Capacity Budget with Absenteeism %: MO Hrs * (1 - Ab%) * Eff%
 *
 * Returns 0 when a denominator is 0; uses 1e-9 tolerance before Math.floor()
 * so floating-point precision never drops exact integers (e.g., 490.0 -> 489).
 */

const EPS = 1e-9;

export const DEFAULT_LEARNING_CURVE = [40, 60, 80, 100];
export const REPEAT_STYLE_WINDOW_DAYS = 42; // 6 weeks

export type ComplexityTier = 'BASIC' | 'SEMI_CRITICAL' | 'CRITICAL';

/** Canonical Peak Plan Efficiency (%) by Complexity Tier (shared across Web & Android). */
export const TIER_PEAK_PLAN_EFF: Record<ComplexityTier, number> = {
  BASIC: 65,
  SEMI_CRITICAL: 55,
  CRITICAL: 50,
};

export function basicTime(observed: number, ratingPct: number): number {
  return observed < 0 || ratingPct < 0 ? 0 : observed * (ratingPct / 100);
}

export function smvFromBasic(basic: number, allowancePct: number): number {
  return basic < 0 ? 0 : basic * (1 + allowancePct / 100);
}

export function calcSmv(observed: number, ratingPct: number, allowancePct: number): number {
  return smvFromBasic(basicTime(observed, ratingPct), allowancePct);
}

export function directManpower(operators: number, helpers: number): number {
  return Math.max(0, operators) + Math.max(0, helpers);
}

export function shiftMinutesFromHours(workingHours: number): number {
  return workingHours <= 0 ? 0 : workingHours * 60;
}

export function grossAvailableMinutes(manpower: number, workingHours: number): number {
  return manpower <= 0 || workingHours <= 0 ? 0 : manpower * shiftMinutesFromHours(workingHours);
}

export function netAvailableMinutes(grossMin: number, nptManMin: number): number {
  return Math.max(0, grossMin - Math.max(0, nptManMin));
}

export function netDailyCapacityFromMinutes(
  manpower: number,
  shiftMinutes: number,
  targetEffPct: number,
): number {
  return manpower <= 0 || shiftMinutes <= 0 || targetEffPct <= 0
    ? 0
    : (manpower * shiftMinutes * targetEffPct) / 100;
}

export function netDailyCapacity(manpower: number, workingHours: number, targetEffPct: number): number {
  return netDailyCapacityFromMinutes(manpower, shiftMinutesFromHours(workingHours), targetEffPct);
}

/** Infers complexity tier from SMV when an explicit tier is not set. */
export function tierFromSmv(smvMin: number): ComplexityTier {
  if (smvMin <= 14.0) return 'BASIC';
  if (smvMin <= 20.0) return 'SEMI_CRITICAL';
  return 'CRITICAL';
}

/**
 * Canonical Peak Plan Efficiency (%) by Complexity Tier:
 *  - Basic (BASIC):               65%
 *  - Semi-Critical (SEMI_CRITICAL): 55%
 *  - Critical (CRITICAL):         50%
 * Falls back to SMV range only if complexity tier is absent.
 */
export function peakPlanEffByTier(
  complexity?: string | null,
  fallbackSmvMin?: number,
): number {
  const norm = (complexity ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (norm === 'BASIC') return TIER_PEAK_PLAN_EFF.BASIC;
  if (norm === 'SEMI_CRITICAL' || norm === 'SEMICRITICAL') return TIER_PEAK_PLAN_EFF.SEMI_CRITICAL;
  if (norm === 'CRITICAL') return TIER_PEAK_PLAN_EFF.CRITICAL;
  if (fallbackSmvMin !== undefined && fallbackSmvMin > 0) {
    return TIER_PEAK_PLAN_EFF[tierFromSmv(fallbackSmvMin)];
  }
  return 0;
}

/**
 * Resolves Peak Production Plan Efficiency (%):
 * Prefers explicit style complexity tier (Basic 65% / Semi-Critical 55% / Critical 50%),
 * falling back to SMV range (<=14: 65%, 14.01-20: 55%, >20: 50%) when tier is omitted.
 */
export function standardPeakPlanEffPct(smvMin: number, complexity?: string | null): number {
  return peakPlanEffByTier(complexity, smvMin);
}

/**
 * Production & Planning Dept Standard: New Style Planning Ladder
 * Applied as % of Peak Plan Target (NOT 100% target):
 *  - SMV < 7.0 (4.5-6.5):     [60, 80, 100]
 *  - SMV 7.0 - 10.99:         [50, 80, 100]
 *  - SMV 11.0 - 20.00:        [50, 70, 80, 100]
 *  - SMV > 20.00:             [40, 60, 80, 100]
 */
export function newStylePlanningLadder(smvMin: number): number[] {
  if (smvMin < 7.0) return [60, 80, 100];
  if (smvMin < 11.0) return [50, 80, 100];
  if (smvMin <= 20.0) return [50, 70, 80, 100];
  return [40, 60, 80, 100];
}

/**
 * Production & Planning Dept Standard: Repeat Style Planning Ladder
 * Applies if same style repeats on the same line within 6 weeks (42 days):
 *  - SMV < 7.0 (4.5-6.5):     [80, 100]
 *  - SMV 7.0 - 10.99:         [70, 100]
 *  - SMV 11.0 - 20.00:        [70, 80, 100]
 *  - SMV > 20.00:             [60, 80, 100]
 */
export function repeatStylePlanningLadder(smvMin: number): number[] {
  if (smvMin < 7.0) return [80, 100];
  if (smvMin < 11.0) return [70, 100];
  if (smvMin <= 20.0) return [70, 80, 100];
  return [60, 80, 100];
}

export function standardPlanningLadder(smvMin: number, isRepeatWithin6Weeks: boolean): number[] {
  return isRepeatWithin6Weeks ? repeatStylePlanningLadder(smvMin) : newStylePlanningLadder(smvMin);
}

/** Checks if a prior run of the same style on the same line ended within 6 weeks (42 calendar days). */
export function isRepeatStyleWithin6Weeks(
  previousEndIso: string | null | undefined,
  newStartIso: string,
): boolean {
  if (!previousEndIso) return false;
  const gap = daysDiffIso(previousEndIso, newStartIso);
  return gap >= 0 && gap <= REPEAT_STYLE_WINDOW_DAYS;
}

export const DEFAULT_COT_CAP_MIN = 90;

/**
 * Production & Planning Dept Standard: Line Feeding Time (minutes)
 *  - Base: Total SMV * 20 (optionally capped at capMin, e.g., 90 min, for realistic large-SMV styles)
 *  - Easy -> Critical changeover: +20% machine setup time
 */
export function lineFeedingTimeMinutes(
  totalSmvMin: number,
  isEasyToCriticalChangeover = false,
  capMin?: number | null,
): number {
  if (totalSmvMin <= 0) return 0;
  const rawBase = totalSmvMin * 20;
  const base = capMin !== undefined && capMin !== null && capMin > 0 ? Math.min(rawBase, capMin) : rawBase;
  return isEasyToCriticalChangeover ? base * 1.2 : base;
}

/** Resolves effective direct manpower according to factory efficiency basis. */
export function effectiveManpower(
  operators: number,
  helpers: number,
  basis: 'HELPER_INCLUSIVE' | 'OPERATOR_ONLY' = 'HELPER_INCLUSIVE',
): number {
  const ops = Math.max(0, operators);
  const hlps = Math.max(0, helpers);
  return basis === 'OPERATOR_ONLY' ? ops : ops + hlps;
}

/**
 * Production & Planning Dept Standard: The First Day of New Style (75% WIP Rule)
 * If previous order balance quantity in the line is > 75% of a day's output,
 * the new style's Day 1 shifts to the next working day (skipping Friday & holidays).
 */
export function resolveNewStyleFirstDay(params: {
  plannedStartIso: string;
  previousOrderBalanceQty: number;
  previousOrderDailyOutput: number;
  holidays: Set<string>;
}): { effectiveStartIso: string; shiftedToNextDay: boolean; balancePctOfDay: number } {
  const { plannedStartIso, previousOrderBalanceQty, previousOrderDailyOutput, holidays } = params;
  const balancePct =
    previousOrderDailyOutput > 0 ? (previousOrderBalanceQty / previousOrderDailyOutput) * 100 : 0;

  let start = plannedStartIso;
  let guard = 0;
  while (!isWorkingDayIso(start, holidays) && guard < 60) {
    start = addDaysIso(start, 1);
    guard++;
  }

  if (previousOrderDailyOutput > 0 && previousOrderBalanceQty > previousOrderDailyOutput * 0.75 + EPS) {
    let next = addDaysIso(start, 1);
    let g2 = 0;
    while (!isWorkingDayIso(next, holidays) && g2 < 60) {
      next = addDaysIso(next, 1);
      g2++;
    }
    return { effectiveStartIso: next, shiftedToNextDay: true, balancePctOfDay: balancePct };
  }

  return { effectiveStartIso: start, shiftedToNextDay: false, balancePctOfDay: balancePct };
}

/**
 * Monthly Capacity Budget Hours (matches factory capacity budget & plan.xls):
 * Net Capacity Hours = MO Hours * (1 - Absenteeism% / 100) * (Eff% / 100)
 * Example from Excel: 165,480 * (1 - 0.05) * 0.50 = 78,603 hrs
 */
export function monthlyBudgetCapacityHours(
  moHours: number,
  absenteeismPct: number,
  efficiencyPct: number,
): number {
  if (moHours <= 0 || efficiencyPct <= 0) return 0;
  const attendanceFactor = Math.max(0, 1 - Math.max(0, absenteeismPct) / 100);
  return (moHours * attendanceFactor * efficiencyPct) / 100;
}

/**
 * Canonical Daily Target Formula:
 *   Daily Target = floor(manpower * shiftMinutes * (efficiencyPct / 100) * (curvePct / 100) / smvMin)
 * At steady state (curvePct = 100): manpower * shiftMinutes * efficiency / SMV.
 */
export function dailyTargetFromMinutes(
  manpower: number,
  shiftMinutes: number,
  targetEffPct: number,
  smvMin: number,
  curvePct = 100,
): number {
  if (smvMin <= 0 || manpower <= 0 || shiftMinutes <= 0 || targetEffPct <= 0 || curvePct <= 0) {
    return 0;
  }
  const raw = (netDailyCapacityFromMinutes(manpower, shiftMinutes, targetEffPct) * (curvePct / 100)) / smvMin;
  return Math.max(0, Math.floor(raw + EPS));
}

export function dailyTarget(
  manpower: number,
  workingHours: number,
  targetEffPct: number,
  curvePct: number,
  smvMin: number,
): number {
  return dailyTargetFromMinutes(manpower, shiftMinutesFromHours(workingHours), targetEffPct, smvMin, curvePct);
}

export function hourlyTarget(
  manpower: number,
  workingHours: number,
  targetEffPct: number,
  curvePct: number,
  smvMin: number,
): number {
  if (workingHours <= 0) return 0;
  const daily = dailyTarget(manpower, workingHours, targetEffPct, curvePct, smvMin);
  return Math.max(0, Math.floor(daily / workingHours + EPS));
}

export function taktTime(availableMin: number, targetPcs: number): number {
  return targetPcs <= 0 ? 0 : availableMin / targetPcs;
}

export function pitchTime(totalSmv: number, manpower: number): number {
  return manpower <= 0 ? 0 : totalSmv / manpower;
}

export function operationCycleTime(opSmv: number, workers: number): number {
  return workers <= 0 ? 0 : opSmv / workers;
}

export function bottleneckCycleTime(ops: Array<{ smv: number; workers: number }>): number {
  if (!ops.length) return 0;
  return Math.max(...ops.map((o) => operationCycleTime(o.smv, o.workers)));
}

export function lineBalancingEfficiency(totalSmv: number, manpower: number, bctMin: number): number {
  const denom = manpower * bctMin;
  return denom <= 0 ? 0 : (totalSmv / denom) * 100;
}

export function balanceLossPct(lbePct: number): number {
  return Math.max(0, 100 - lbePct);
}

export function earnedMinutes(goodQty: number, smvMin: number): number {
  return goodQty <= 0 || smvMin <= 0 ? 0 : goodQty * smvMin;
}

export function grossEfficiencyPct(earned: number, gross: number): number {
  return gross <= 0 ? 0 : (earned / gross) * 100;
}

export function netEfficiencyPct(earned: number, net: number): number {
  return net <= 0 ? 0 : (earned / net) * 100;
}

export function nptPct(nptMin: number, gross: number): number {
  return gross <= 0 ? 0 : (Math.max(0, nptMin) / gross) * 100;
}

export function labourProductivity(goodQty: number, manpower: number, workingHours: number): number {
  const denom = manpower * workingHours;
  return denom <= 0 ? 0 : goodQty / denom;
}

export function requiredMinutes(orderQty: number, smvMin: number): number {
  return orderQty <= 0 || smvMin <= 0 ? 0 : orderQty * smvMin;
}

export function capacityUtilizationPct(bookedRequiredMin: number, netCapacityMin: number): number {
  return netCapacityMin <= 0 ? 0 : (bookedRequiredMin / netCapacityMin) * 100;
}

export function catchUpTarget(remainingQty: number, remainingWorkingDays: number): number {
  if (remainingQty <= 0 || remainingWorkingDays <= 0) return 0;
  return Math.ceil(remainingQty / remainingWorkingDays - EPS);
}

export function dhuPct(totalDefects: number, checked: number): number {
  return checked <= 0 ? 0 : (totalDefects / checked) * 100;
}

export function alterPct(alterQty: number, checked: number): number {
  return checked <= 0 ? 0 : (alterQty / checked) * 100;
}

export function rejectPct(rejectQty: number, checked: number): number {
  return checked <= 0 ? 0 : (rejectQty / checked) * 100;
}

export function rftPct(passQty: number, checked: number): number {
  return checked <= 0 ? 0 : (passQty / checked) * 100;
}

/** Dia is used for marker width, NOT in knit weight calculation (TRD Sec 3). */
export function knitFabricKg(bodyAreaM2: number, gsm: number, qty: number, lossPct: number): number {
  if (bodyAreaM2 <= 0 || gsm <= 0 || qty <= 0) return 0;
  return bodyAreaM2 * (gsm / 1000) * qty * (1 + Math.max(0, lossPct) / 100);
}

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isFridayIso(iso: string): boolean {
  return new Date(`${iso}T12:00:00Z`).getUTCDay() === 5;
}

export function isWorkingDayIso(iso: string, holidays: Set<string>): boolean {
  return !isFridayIso(iso) && !holidays.has(iso);
}

export function daysDiffIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T12:00:00Z`).getTime();
  const b = new Date(`${toIso}T12:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function workingDaysBetweenIso(startIso: string, endIso: string, holidays: Set<string>): number {
  if (endIso < startIso) return 0;
  let cur = startIso;
  let count = 0;
  let guard = 0;
  while (cur <= endIso && guard < 1500) {
    if (isWorkingDayIso(cur, holidays)) count++;
    cur = addDaysIso(cur, 1);
    guard++;
  }
  return count;
}

export interface RampUpResult {
  workingDaysRequired: number;
  projectedEndDate: string;
  effectiveNetCapacityMin: number;
  feedingTimeMinDeducted?: number;
  schedule: Array<{
    day: number;
    date: string;
    curvePct: number;
    plannedPcs: number;
    cumulative: number;
    feedingUsedMin?: number;
    availableMin?: number;
  }>;
}

export function calculateRampUp(params: {
  orderQty: number;
  manpower: number;
  workingHours: number;
  targetEffPct: number;
  smvMin: number;
  learningCurve?: number[];
  startDate: string;
  holidays: Set<string>;
  feedingTimeMin?: number;
}): RampUpResult {
  const { orderQty, manpower, workingHours, targetEffPct, smvMin, startDate, holidays } = params;
  const curve = params.learningCurve?.length ? params.learningCurve : DEFAULT_LEARNING_CURVE;
  if (orderQty <= 0 || manpower <= 0 || workingHours <= 0 || targetEffPct <= 0 || smvMin <= 0) {
    return {
      workingDaysRequired: 0,
      projectedEndDate: startDate,
      effectiveNetCapacityMin: 0,
      feedingTimeMinDeducted: 0,
      schedule: [],
    };
  }
  const dayShiftMin = shiftMinutesFromHours(workingHours);
  let pendingFeedingMin = Math.max(0, params.feedingTimeMin ?? 0);
  let totalFeedingDeducted = 0;
  const schedule: RampUpResult['schedule'] = [];
  let cumulative = 0;
  let workDay = 0;
  let totalCapMin = 0;
  let current = startDate;
  let guard = 0;

  while (cumulative < orderQty && guard < 1500) {
    if (isWorkingDayIso(current, holidays)) {
      workDay++;
      const curvePct = curve[workDay - 1] ?? curve[curve.length - 1];
      const feedingUsedMin = Math.min(dayShiftMin, pendingFeedingMin);
      pendingFeedingMin -= feedingUsedMin;
      totalFeedingDeducted += feedingUsedMin;
      const availableMin = Math.max(0, dayShiftMin - feedingUsedMin);
      const planned =
        availableMin > 0
          ? dailyTargetFromMinutes(manpower, availableMin, targetEffPct, smvMin, curvePct)
          : 0;
      if (planned <= 0 && pendingFeedingMin <= 0 && feedingUsedMin <= 0) break;
      const dayCapMin = (netDailyCapacityFromMinutes(manpower, availableMin, targetEffPct) * curvePct) / 100;
      cumulative += Math.min(planned, orderQty - cumulative);
      totalCapMin += dayCapMin;
      schedule.push({
        day: workDay,
        date: current,
        curvePct,
        plannedPcs: planned,
        cumulative,
        feedingUsedMin,
        availableMin,
      });
    }
    if (cumulative < orderQty) current = addDaysIso(current, 1);
    guard++;
  }

  return {
    workingDaysRequired: workDay,
    projectedEndDate: schedule[schedule.length - 1]?.date ?? startDate,
    effectiveNetCapacityMin: totalCapMin,
    feedingTimeMinDeducted: totalFeedingDeducted,
    schedule,
  };
}

export function achievementTone(pct: number): 'green' | 'amber' | 'red' {
  if (pct >= 95) return 'green';
  if (pct >= 85) return 'amber';
  return 'red';
}

export function capacityStatus(utilPct: number): 'OPEN' | 'HIGH' | 'OVERBOOKED' {
  if (utilPct > 100) return 'OVERBOOKED';
  if (utilPct >= 85) return 'HIGH';
  return 'OPEN';
}

/**
 * Calculates total available net capacity minutes for a plan from its start date
 * up to (and including) the order's ex-factory date, honoring Friday/holiday exclusions
 * and the active learning curve ladder. Used to compute true capacity utilization
 * so late orders properly report >100% (Overbooked).
 */
export function planCapacityBeforeExFactoryMin(params: {
  startDate: string;
  exFactory: string;
  manpower: number;
  workingHours: number;
  targetEffPct: number;
  learningCurve?: number[];
  holidays: Set<string>;
  feedingTimeMin?: number;
}): number {
  const { startDate, exFactory, manpower, workingHours, targetEffPct, holidays } = params;
  if (exFactory < startDate || manpower <= 0 || workingHours <= 0 || targetEffPct <= 0) return 0;
  const curve = params.learningCurve?.length ? params.learningCurve : DEFAULT_LEARNING_CURVE;
  const dayShiftMin = shiftMinutesFromHours(workingHours);
  let pendingFeedingMin = Math.max(0, params.feedingTimeMin ?? 0);

  let cur = startDate;
  let workDay = 0;
  let totalCapMin = 0;
  let guard = 0;

  while (cur <= exFactory && guard < 1500) {
    if (isWorkingDayIso(cur, holidays)) {
      workDay++;
      const curvePct = curve[workDay - 1] ?? curve[curve.length - 1];
      const feedingUsedMin = Math.min(dayShiftMin, pendingFeedingMin);
      pendingFeedingMin -= feedingUsedMin;
      const availableMin = Math.max(0, dayShiftMin - feedingUsedMin);
      totalCapMin += (netDailyCapacityFromMinutes(manpower, availableMin, targetEffPct) * curvePct) / 100;
    }
    cur = addDaysIso(cur, 1);
    guard++;
  }
  return totalCapMin;
}

/**
 * Finds plans on the same sewing line whose date range [start_date, projected_end]
 * overlaps with [startIso, endIso].
 */
export function findOverlappingPlans<
  T extends { id: string; line_id: string; start_date: string; projected_end: string },
>(
  plans: T[],
  lineId: string,
  startIso: string,
  endIso: string,
  excludePlanId?: string,
): T[] {
  return plans.filter(
    (p) =>
      p.id !== excludePlanId &&
      p.line_id === lineId &&
      p.start_date <= endIso &&
      p.projected_end >= startIso,
  );
}

/**
 * Calculates shift net hours from HH:MM start/end and break minutes (handles midnight wrap).
 */
export function computeShiftNetHours(
  startTime: string,
  endTime: string,
  breakMin: number,
): { netHours: number; crossesMidnight: boolean } {
  const parseMin = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };
  const s = parseMin(startTime);
  const e = parseMin(endTime);
  const crossesMidnight = e <= s;
  const spanMin = crossesMidnight ? e + 1440 - s : e - s;
  const netMin = Math.max(0, spanMin - Math.max(0, breakMin));
  return { netHours: Number((netMin / 60).toFixed(2)), crossesMidnight };
}

export const FULL_DAY_SLOT = 'FULL_DAY';

export function isFullDaySlot(hourSlot: string): boolean {
  return hourSlot === FULL_DAY_SLOT;
}

/**
 * Returns working hours represented by a production log entry:
 * - If `actualHours` is provided (finite & > 0), use it directly (supports 8h, 10h, 11h, 12h OT, etc.)
 * - Otherwise FULL_DAY daily summary entries count for the line's full shift net hours (default 10h)
 * - Hourly slot entries (e.g. "08:00-09:00") count for 1 hour
 */
export function entryWorkingHours(
  hourSlot: string,
  shiftNetHours = 10,
  actualHours?: number | null,
): number {
  if (actualHours != null && Number.isFinite(actualHours) && actualHours > 0) {
    return actualHours;
  }
  if (isFullDaySlot(hourSlot)) {
    return shiftNetHours > 0 ? shiftNetHours : 10;
  }
  return 1;
}

export function formatSlotLabel(hourSlot: string): string {
  return isFullDaySlot(hourSlot) ? 'Daily Total' : hourSlot;
}

export interface CatchUpMetrics {
  remainingQty: number;
  remainingWorkingDays: number;
  requiredPerDay: number;
  steadyDailyCap: number;
  gapPerDay: number;
  extraOtHoursPerDay: number;
  status: 'COMPLETED' | 'NOT_STARTED' | 'OVERDUE' | 'AT_RISK' | 'BEHIND' | 'ON_TRACK';
}

/**
 * Computes catch-up requirement and recovery status for a loaded sewing plan as of `asOfIso`.
 * - If `actualOnAsOfDate > 0`, remaining working days start the day after `asOfIso`.
 * - Otherwise, remaining working days include `asOfIso` (when it is a working day).
 */
export function computeCatchUpMetrics(params: {
  planQty: number;
  startDate: string;
  exFactory: string;
  asOfIso: string;
  plannedCumToDate: number;
  actualCumToDate: number;
  actualOnAsOfDate: number;
  manpower: number;
  shiftHours: number;
  targetEffPct: number;
  smvMin: number;
  holidays: Set<string>;
}): CatchUpMetrics {
  const {
    planQty,
    startDate,
    exFactory,
    asOfIso,
    plannedCumToDate,
    actualCumToDate,
    actualOnAsOfDate,
    manpower,
    shiftHours,
    targetEffPct,
    smvMin,
    holidays,
  } = params;

  const remainingQty = Math.max(0, planQty - actualCumToDate);
  const steadyDailyCap = dailyTarget(manpower, shiftHours, targetEffPct, 100, smvMin);

  if (remainingQty <= 0 && planQty > 0) {
    return {
      remainingQty: 0,
      remainingWorkingDays: 0,
      requiredPerDay: 0,
      steadyDailyCap,
      gapPerDay: 0,
      extraOtHoursPerDay: 0,
      status: 'COMPLETED',
    };
  }

  const remStartBase = actualOnAsOfDate > 0 ? addDaysIso(asOfIso, 1) : asOfIso;
  const remStart = remStartBase < startDate ? startDate : remStartBase;
  const remainingWorkingDays = remStart <= exFactory ? workingDaysBetweenIso(remStart, exFactory, holidays) : 0;
  const requiredPerDay = catchUpTarget(remainingQty, remainingWorkingDays);
  const gapPerDay = requiredPerDay > 0 ? requiredPerDay - steadyDailyCap : 0;
  const pcsPerHour = shiftHours > 0 ? steadyDailyCap / shiftHours : 0;
  const extraOtHoursPerDay =
    gapPerDay > 0 && pcsPerHour > 0 ? Number((gapPerDay / pcsPerHour).toFixed(1)) : 0;

  let status: CatchUpMetrics['status'];
  if (asOfIso < startDate && actualCumToDate === 0) {
    status = 'NOT_STARTED';
  } else if (remainingWorkingDays <= 0) {
    status = 'OVERDUE';
  } else if (requiredPerDay > steadyDailyCap) {
    status = 'AT_RISK';
  } else if (actualCumToDate < plannedCumToDate) {
    status = 'BEHIND';
  } else {
    status = 'ON_TRACK';
  }

  return {
    remainingQty,
    remainingWorkingDays,
    requiredPerDay,
    steadyDailyCap,
    gapPerDay,
    extraOtHoursPerDay,
    status,
  };
}

export const EXCESS_CUT_WARNING_PCT = 105;

export interface WipBalances {
  cuttingWip: number;
  sewingWip: number;
  finishingWip: number;
  packingWip: number;
  exFactoryBalance: number;
  totalFactoryWip: number;
  orderBalanceToShip: number;
  cutPct: number;
  shipPct: number;
  cutToShipPct: number;
  cutToShipLossQty: number;
  cutToShipLossPct: number;
  isExcessCut: boolean;
  excessCutQty: number;
  rejectQty: number;
  rejectPctOfCut: number;
  netSellableAfterReject: number;
  effectiveShortfallRisk: boolean;
  shortfallRiskQty: number;
  warningOverInput: boolean;
  warningOverSew: boolean;
  warningOverFinish: boolean;
  warningOverPack: boolean;
  warningOverShip: boolean;
}

/**
 * Pure End-to-End Garments WIP Pipeline Calculator:
 *   Cutting -> Input -> Sewing (auto from floor logs) -> Finishing -> Packing -> Shipment
 * Also computes Gap #5 metrics: Cut-to-Ship %, Excess Cut (>105%), and QC Reject shortfall risk.
 */
export function computeWipBalances(params: {
  orderQty: number;
  cut: number;
  input: number;
  sewing: number;
  finishing: number;
  packing: number;
  shipment: number;
  rejectQty?: number;
}): WipBalances {
  const { orderQty, cut, input, sewing, finishing, packing, shipment } = params;
  const rejectQty = Math.max(0, params.rejectQty ?? 0);
  const cuttingWip = Math.max(0, cut - input);
  const sewingWip = Math.max(0, input - sewing);
  const finishingWip = Math.max(0, sewing - finishing);
  const packingWip = Math.max(0, finishing - packing);
  const exFactoryBalance = Math.max(0, packing - shipment);
  const totalFactoryWip = cuttingWip + sewingWip + finishingWip + packingWip;
  const orderBalanceToShip = Math.max(0, orderQty - shipment);
  const cutPct = orderQty > 0 ? (cut / orderQty) * 100 : 0;
  const shipPct = orderQty > 0 ? (shipment / orderQty) * 100 : 0;
  const cutToShipPct = cut > 0 ? (shipment / cut) * 100 : 0;
  const cutToShipLossQty = Math.max(0, cut - shipment);
  const cutToShipLossPct = cut > 0 ? (cutToShipLossQty / cut) * 100 : 0;
  const isExcessCut = orderQty > 0 && cutPct > EXCESS_CUT_WARNING_PCT + EPS;
  const excessCutQty = orderQty > 0 ? Math.max(0, Math.round(cut - orderQty)) : 0;
  const rejectPctOfCut = cut > 0 ? (rejectQty / cut) * 100 : 0;
  const netSellableAfterReject = Math.max(0, cut - rejectQty);
  const effectiveShortfallRisk = orderQty > 0 && cut >= orderQty && netSellableAfterReject < orderQty;
  const shortfallRiskQty = effectiveShortfallRisk ? orderQty - netSellableAfterReject : 0;
  return {
    cuttingWip,
    sewingWip,
    finishingWip,
    packingWip,
    exFactoryBalance,
    totalFactoryWip,
    orderBalanceToShip,
    cutPct,
    shipPct,
    cutToShipPct,
    cutToShipLossQty,
    cutToShipLossPct,
    isExcessCut,
    excessCutQty,
    rejectQty,
    rejectPctOfCut,
    netSellableAfterReject,
    effectiveShortfallRisk,
    shortfallRiskQty,
    warningOverInput: cut > 0 && input > cut,
    warningOverSew: input > 0 && sewing > input,
    warningOverFinish: sewing > 0 && finishing > sewing,
    warningOverPack: finishing > 0 && packing > finishing,
    warningOverShip: packing > 0 && shipment > packing,
  };
}

export interface MachinePoolStatus {
  availableQty: number;
  effectiveDemand: number;
  surplusOrShortage: number;
  utilizationPct: number;
  isShortage: boolean;
}

/**
 * Pure Machine & Folder Pool readiness calculator:
 * - availableQty = max(0, totalQty - inMaintenanceQty)
 * - effectiveDemand = obAutoDemand + manualAllocatedQty
 * - surplusOrShortage = availableQty - effectiveDemand (< 0 indicates shortage)
 */
export function computeMachinePoolStatus(params: {
  totalQty: number;
  inMaintenanceQty: number;
  obAutoDemand: number;
  manualAllocatedQty: number;
}): MachinePoolStatus {
  const availableQty = Math.max(0, params.totalQty - Math.max(0, params.inMaintenanceQty));
  const effectiveDemand = Math.max(0, params.obAutoDemand) + Math.max(0, params.manualAllocatedQty);
  const surplusOrShortage = availableQty - effectiveDemand;
  const utilizationPct =
    availableQty > 0 ? (effectiveDemand / availableQty) * 100 : effectiveDemand > 0 ? 100 : 0;
  return {
    availableQty,
    effectiveDemand,
    surplusOrShortage,
    utilizationPct,
    isShortage: surplusOrShortage < 0,
  };
}

// =============================================================================
// Phase 4: Alerts, Idle Line Target & Cumulative Hourly Variance (Shared Rules)
// =============================================================================

export const EX_FACTORY_ALERT_WORKING_DAYS = 14;

export const STANDARD_HOUR_SLOTS = [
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
] as const;

/**
 * Maps an hourly slot string (e.g. '10:00-11:00') to its 1-based working hour number
 * within the shift (1..10, skipping lunch 12:00-13:00).
 * Returns null for FULL_DAY / DAY-TOTAL slots.
 */
export function shiftHourIndex(hourSlot: string): number | null {
  if (isFullDaySlot(hourSlot)) return null;
  const normalized = hourSlot.trim();
  const idx = STANDARD_HOUR_SLOTS.indexOf(normalized as (typeof STANDARD_HOUR_SLOTS)[number]);
  if (idx >= 0) return idx + 1;
  const match = normalized.match(/^(\d{1,2}):\d{2}/);
  if (!match) return 1;
  const startHr = Number(match[1]);
  if (!Number.isFinite(startHr)) return 1;
  if (startHr < 8) return 1;
  if (startHr <= 11) return startHr - 7;
  if (startHr === 12) return 4;
  return Math.max(1, startHr - 8);
}

/**
 * Cumulative target up to the given working hour slot:
 *   - Idle / unallocated lines (perHourTarget <= 0) => 0
 *   - FULL_DAY slot => dailyCap (or perHourTarget * 10)
 *   - Hourly slot (Hour N) => min(dailyCap, perHourTarget * N)
 */
export function cumulativeHourlyTarget(
  perHourTarget: number,
  hourSlot: string,
  dailyCap?: number,
): number {
  if (perHourTarget <= 0) return 0;
  if (isFullDaySlot(hourSlot)) {
    return dailyCap !== undefined && dailyCap > 0 ? dailyCap : perHourTarget * 10;
  }
  const hrIdx = shiftHourIndex(hourSlot) ?? 1;
  const cum = perHourTarget * hrIdx;
  if (dailyCap !== undefined && dailyCap > 0) {
    return Math.min(dailyCap, cum);
  }
  return cum;
}

export interface HourlyCumulativeVarianceResult {
  hourNumber: number | null;
  cumActual: number;
  cumTarget: number;
  variance: number;
  achievementPct: number | null;
}

/**
 * Computes hourly variance by comparing cumulative actual output up to that hour
 * against cumulative target up to that hour.
 */
export function hourlyCumulativeVariance(params: {
  cumActualUpToHour: number;
  perHourTarget: number;
  hourSlot: string;
  dailyCap?: number;
}): HourlyCumulativeVarianceResult {
  const hourNumber = shiftHourIndex(params.hourSlot);
  const cumTarget = cumulativeHourlyTarget(params.perHourTarget, params.hourSlot, params.dailyCap);
  const cumActual = Math.max(0, params.cumActualUpToHour);
  const variance = cumActual - cumTarget;
  const achievementPct = cumTarget > 0 ? (cumActual / cumTarget) * 100 : null;
  return { hourNumber, cumActual, cumTarget, variance, achievementPct };
}

/** Idle lines (no allocated plan) MUST have 0 target. */
export function activeLineDailyTarget(params: {
  hasAllocation: boolean;
  manpower: number;
  workingHours: number;
  targetEffPct: number;
  curvePct: number;
  smvMin: number;
}): number {
  if (!params.hasAllocation) return 0;
  return dailyTarget(
    params.manpower,
    params.workingHours,
    params.targetEffPct,
    params.curvePct,
    params.smvMin,
  );
}

export type OrderDeliveryRiskCode =
  | 'COMPLETED'
  | 'OVERDUE'
  | 'LATE_PLAN'
  | 'UNALLOCATED_NEAR_EX_FACTORY'
  | 'PARTIAL_UNALLOCATED_NEAR_EX_FACTORY'
  | 'UNALLOCATED'
  | 'ON_SCHEDULE';

export interface OrderExFactoryRisk {
  code: OrderDeliveryRiskCode;
  isRedAlert: boolean;
  label: string;
  reason: string;
  workingDaysLeft: number;
  unallocatedQty: number;
}

/**
 * Evaluates ex-factory delivery risk for an order:
 * Triggers a RED alert when an incomplete order is:
 *  1. Past ex-factory date (OVERDUE),
 *  2. Allocated with projected finish > ex-factory date (LATE_PLAN),
 *  3. Unallocated or partially unallocated within EX_FACTORY_ALERT_WORKING_DAYS (14 wd) of ex-factory.
 */
export function evaluateOrderExFactoryRisk(params: {
  orderQty: number;
  allocatedQty: number;
  producedQty: number;
  shippedQty?: number;
  status: string;
  exFactoryIso: string;
  asOfIso: string;
  maxProjectedEndIso?: string | null;
  holidays: Set<string>;
  nearThresholdWorkingDays?: number;
}): OrderExFactoryRisk {
  const {
    orderQty,
    allocatedQty,
    producedQty,
    shippedQty,
    status,
    exFactoryIso,
    asOfIso,
    maxProjectedEndIso,
    holidays,
    nearThresholdWorkingDays = EX_FACTORY_ALERT_WORKING_DAYS,
  } = params;

  const unallocatedQty = Math.max(0, orderQty - Math.max(0, allocatedQty));
  const isCompleted =
    status === 'Completed' || (shippedQty !== undefined && orderQty > 0 && shippedQty >= orderQty);

  const isOverdue = exFactoryIso < asOfIso;
  const workingDaysLeft = isOverdue
    ? -workingDaysBetweenIso(exFactoryIso, asOfIso, holidays)
    : workingDaysBetweenIso(asOfIso, exFactoryIso, holidays);

  if (isCompleted) {
    return {
      code: 'COMPLETED',
      isRedAlert: false,
      label: 'Completed',
      reason: 'Order completed',
      workingDaysLeft,
      unallocatedQty: 0,
    };
  }

  if (isOverdue) {
    return {
      code: 'OVERDUE',
      isRedAlert: true,
      label: 'Overdue',
      reason: `Ex-factory ${exFactoryIso} passed (${Math.abs(workingDaysLeft)} wd overdue)${allocatedQty <= 0 ? ' · Unallocated' : ''}.`,
      workingDaysLeft,
      unallocatedQty,
    };
  }

  if (maxProjectedEndIso && maxProjectedEndIso > exFactoryIso) {
    return {
      code: 'LATE_PLAN',
      isRedAlert: true,
      label: 'Late Risk',
      reason: `Projected finish ${maxProjectedEndIso} exceeds ex-factory ${exFactoryIso}.`,
      workingDaysLeft,
      unallocatedQty,
    };
  }

  if (allocatedQty <= 0 && workingDaysLeft <= nearThresholdWorkingDays) {
    return {
      code: 'UNALLOCATED_NEAR_EX_FACTORY',
      isRedAlert: true,
      label: 'Unallocated Risk',
      reason: `Unallocated with only ${workingDaysLeft} working day(s) left before ex-factory ${exFactoryIso}.`,
      workingDaysLeft,
      unallocatedQty,
    };
  }

  if (allocatedQty > 0 && unallocatedQty > 0 && workingDaysLeft <= nearThresholdWorkingDays) {
    return {
      code: 'PARTIAL_UNALLOCATED_NEAR_EX_FACTORY',
      isRedAlert: true,
      label: 'Partial Unalloc Risk',
      reason: `${fmtInt(unallocatedQty)} pcs still unallocated with ${workingDaysLeft} working day(s) to ex-factory ${exFactoryIso}.`,
      workingDaysLeft,
      unallocatedQty,
    };
  }

  if (allocatedQty <= 0) {
    return {
      code: 'UNALLOCATED',
      isRedAlert: false,
      label: 'Unallocated',
      reason: `Not yet allocated to a sewing line (${workingDaysLeft} wd left).`,
      workingDaysLeft,
      unallocatedQty,
    };
  }

  return {
    code: 'ON_SCHEDULE',
    isRedAlert: false,
    label: producedQty > 0 ? 'On Track' : 'Scheduled',
    reason: `Allocated within ex-factory ${exFactoryIso} (${workingDaysLeft} wd left).`,
    workingDaysLeft,
    unallocatedQty,
  };
}

export const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
export const fmtNum = (n: number, d = 2) => n.toFixed(d);
export const fmtPct = (n: number, d = 1) => `${n.toFixed(d)}%`;

// =============================================================================
// Phase 5: Calendar-Based Factory Capacity & Planned Sewing Date Month Booking
// =============================================================================

const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function monthKeyFromIso(iso: string): string {
  return iso.trim().slice(0, 7);
}

export function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const m = Number(mStr);
  if (!Number.isFinite(m) || m < 1 || m > 12) return monthKey;
  return `${MONTH_SHORT_NAMES[m - 1]} ${yStr}`;
}

export function nextMonthKey(monthKey: string, offsetMonths: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthKey;
  const total = y * 12 + (m - 1) + offsetMonths;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}`;
}

export interface MonthCalendarInfo {
  monthKey: string;
  label: string;
  calendarDays: number;
  workingDays: number;
  fridays: number;
  holidays: number;
}

/**
 * Counts actual working days in a calendar month (YYYY-MM), excluding Fridays
 * and configured factory holidays.
 */
export function monthCalendarSummary(monthKey: string, holidays: Set<string>): MonthCalendarInfo {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return { monthKey, label: monthKey, calendarDays: 0, workingDays: 0, fridays: 0, holidays: 0 };
  }
  const calendarDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let workingDays = 0;
  let fridays = 0;
  let holidayCount = 0;
  for (let d = 1; d <= calendarDays; d++) {
    const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (isFridayIso(iso)) {
      fridays++;
    } else if (holidays.has(iso)) {
      holidayCount++;
    } else {
      workingDays++;
    }
  }
  return {
    monthKey,
    label: formatMonthLabel(monthKey),
    calendarDays,
    workingDays,
    fridays,
    holidays: holidayCount,
  };
}

export interface CapacityLineInput {
  id: string;
  code: string;
  stdOperators: number;
  stdHelpers: number;
  active: boolean;
}

export interface CapacityPlanInput {
  id: string;
  lineId: string;
  lineCode: string;
  orderStyleId: string;
  styleCode: string;
  buyer: string;
  startDateIso: string;
  qty: number;
  smvMin: number;
  targetEffPct: number;
  shiftHours: number;
  learningCurve: number[];
  feedingTimeMin?: number;
}

export interface MonthOrderBooking {
  planId: string;
  orderStyleId: string;
  styleCode: string;
  buyer: string;
  lineCode: string;
  firstSewDate: string;
  lastSewDate: string;
  workingDaysInMonth: number;
  bookedPcs: number;
  bookedHours: number;
}

export interface MonthlyCapacityRow {
  monthKey: string;
  label: string;
  workingDays: number;
  fridays: number;
  holidays: number;
  activeLines: number;
  totalManpower: number;
  shiftHours: number;
  grossMoHours: number;
  netCapacityHours: number;
  bookedHours: number;
  bookedPcs: number;
  openHours: number;
  overbookedHours: number;
  utilizationPct: number;
  status: 'OPEN' | 'HIGH' | 'OVERBOOKED';
  bookings: MonthOrderBooking[];
}

/**
 * Unified Phase 5 Factory Monthly Capacity & Planned Sewing Date Booking Engine:
 *  - Capacity per calendar month is derived strictly from actual active lines,
 *    direct manpower (operators + helpers), shift net hours, and the working calendar
 *    (excluding Fridays & configured holidays).
 *  - Each allocated plan is booked day-by-day into the exact calendar months of its
 *    planned sewing schedule (via calculateRampUp).
 *  - No fixed 3-group product capacity split.
 */
export function computeMonthlyFactoryCapacity(params: {
  lines: CapacityLineInput[];
  defaultShiftHours: number;
  absenteeismPct: number;
  efficiencyPct: number;
  holidays: Set<string>;
  asOfIso: string;
  horizonMonths: number;
  plans: CapacityPlanInput[];
  efficiencyBasis?: 'HELPER_INCLUSIVE' | 'OPERATOR_ONLY';
}): MonthlyCapacityRow[] {
  const basis = params.efficiencyBasis ?? 'HELPER_INCLUSIVE';
  const activeLines = params.lines.filter((l) => l.active);
  const lineById = new Map(params.lines.map((l) => [l.id, l]));
  const totalManpower = activeLines.reduce(
    (s, l) => s + effectiveManpower(l.stdOperators, l.stdHelpers, basis),
    0,
  );
  const shiftHours = params.defaultShiftHours > 0 ? params.defaultShiftHours : 10;

  // Map: monthKey -> list of MonthOrderBooking
  const bookingsByMonth = new Map<string, MonthOrderBooking[]>();

  for (const plan of params.plans) {
    if (plan.qty <= 0 || plan.smvMin <= 0) continue;
    const line = lineById.get(plan.lineId);
    const mp = line ? effectiveManpower(line.stdOperators, line.stdHelpers, basis) : 0;
    if (mp <= 0) continue;
    const ramp = calculateRampUp({
      orderQty: plan.qty,
      manpower: mp,
      workingHours: plan.shiftHours > 0 ? plan.shiftHours : shiftHours,
      targetEffPct: plan.targetEffPct,
      smvMin: plan.smvMin,
      learningCurve: plan.learningCurve,
      startDate: plan.startDateIso,
      holidays: params.holidays,
      feedingTimeMin: plan.feedingTimeMin ?? 0,
    });

    // Group day-by-day planned sewing output into calendar months (YYYY-MM)
    const perMonth = new Map<
      string,
      { first: string; last: string; days: number; pcs: number; hours: number }
    >();
    let prevCum = 0;
    for (const day of ramp.schedule) {
      const dayPcs = Math.max(0, day.cumulative - prevCum);
      prevCum = day.cumulative;
      if (dayPcs <= 0) continue;
      const mk = monthKeyFromIso(day.date);
      const dayHrs = requiredMinutes(dayPcs, plan.smvMin) / 60;
      const cur = perMonth.get(mk);
      if (!cur) {
        perMonth.set(mk, { first: day.date, last: day.date, days: 1, pcs: dayPcs, hours: dayHrs });
      } else {
        cur.last = day.date;
        cur.days += 1;
        cur.pcs += dayPcs;
        cur.hours += dayHrs;
      }
    }

    perMonth.forEach((agg, mk) => {
      const list = bookingsByMonth.get(mk) ?? [];
      list.push({
        planId: plan.id,
        orderStyleId: plan.orderStyleId,
        styleCode: plan.styleCode,
        buyer: plan.buyer,
        lineCode: plan.lineCode,
        firstSewDate: agg.first,
        lastSewDate: agg.last,
        workingDaysInMonth: agg.days,
        bookedPcs: agg.pcs,
        bookedHours: agg.hours,
      });
      bookingsByMonth.set(mk, list);
    });
  }

  const startMonth = monthKeyFromIso(params.asOfIso);
  const monthKeySet = new Set<string>();
  const monthsCount = Math.max(1, Math.min(12, Math.round(params.horizonMonths)));
  for (let i = 0; i < monthsCount; i++) {
    monthKeySet.add(nextMonthKey(startMonth, i));
  }
  bookingsByMonth.forEach((_v, mk) => monthKeySet.add(mk));

  const sortedMonthKeys = [...monthKeySet].sort();

  return sortedMonthKeys.map((mk) => {
    const cal = monthCalendarSummary(mk, params.holidays);
    const grossMoHours = totalManpower * cal.workingDays * shiftHours;
    const netCapacityHours = monthlyBudgetCapacityHours(
      grossMoHours,
      params.absenteeismPct,
      params.efficiencyPct,
    );
    const bookings = (bookingsByMonth.get(mk) ?? []).sort((a, b) =>
      a.firstSewDate.localeCompare(b.firstSewDate),
    );
    const bookedHours = bookings.reduce((s, b) => s + b.bookedHours, 0);
    const bookedPcs = bookings.reduce((s, b) => s + b.bookedPcs, 0);
    const openHours = Math.max(0, netCapacityHours - bookedHours);
    const overbookedHours = Math.max(0, bookedHours - netCapacityHours);
    const utilizationPct = capacityUtilizationPct(bookedHours, netCapacityHours);
    return {
      monthKey: mk,
      label: cal.label,
      workingDays: cal.workingDays,
      fridays: cal.fridays,
      holidays: cal.holidays,
      activeLines: activeLines.length,
      totalManpower,
      shiftHours,
      grossMoHours,
      netCapacityHours,
      bookedHours,
      bookedPcs,
      openHours,
      overbookedHours,
      utilizationPct,
      status: capacityStatus(utilizationPct),
      bookings,
    };
  });
}

export type ForecastPaceSource =
  | 'COMPLETED'
  | 'BASELINE'
  | 'SLIPPED_START'
  | 'ACTUAL_PACE'
  | 'PLANNED_REMAINING';

export interface PlanLiveForecastResult {
  forecastEndIso: string;
  remainingQty: number;
  producedQty: number;
  slippageDays: number; // calendar days: positive = slipped later than baseline, negative = ahead
  isBehindPlan: boolean;
  isLateForecast: boolean;
  actualDailyAvg: number | null;
  completedDaysCount: number;
  paceSource: ForecastPaceSource;
}

function advanceWorkingDaysInclusive(startIso: string, workDaysNeeded: number, holidays: Set<string>): string {
  if (workDaysNeeded <= 0) return startIso;
  let cur = startIso;
  let counted = 0;
  let guard = 0;
  while (guard < 1500) {
    if (isWorkingDayIso(cur, holidays)) {
      counted++;
      if (counted >= workDaysNeeded) return cur;
    }
    cur = addDaysIso(cur, 1);
    guard++;
  }
  return cur;
}

/**
 * Dynamic Gantt Re-Forecasting (Gap #3):
 * Compares the frozen baseline `projected_end` against a live `forecast_end`
 * computed from remaining quantity, actual completed-day run rate (avoiding
 * partial-day hourly distortion), and working calendar (Fridays/holidays skipped).
 */
export function computePlanLiveForecast(params: {
  planQty: number;
  producedQty: number;
  baselineProjectedEndIso: string;
  startDateIso: string;
  asOfIso: string;
  exFactoryIso?: string;
  manpower: number;
  workingHours: number;
  targetEffPct: number;
  smvMin: number;
  learningCurve?: number[];
  feedingTimeMin?: number;
  holidays: Set<string>;
  completedDaysQty?: number;
  completedDaysCount?: number;
  hasLogOnAsOfDate?: boolean;
  lastLogDateIso?: string | null;
}): PlanLiveForecastResult {
  const {
    planQty,
    producedQty,
    baselineProjectedEndIso,
    startDateIso,
    asOfIso,
    exFactoryIso,
    manpower,
    workingHours,
    targetEffPct,
    smvMin,
    holidays,
    completedDaysQty = 0,
    completedDaysCount = 0,
    hasLogOnAsOfDate = false,
    lastLogDateIso = null,
  } = params;
  const curve = params.learningCurve?.length ? params.learningCurve : DEFAULT_LEARNING_CURVE;
  const remainingQty = Math.max(0, planQty - producedQty);

  if (planQty > 0 && remainingQty <= 0) {
    const doneDate = lastLogDateIso ?? baselineProjectedEndIso;
    const slippageDays = daysDiffIso(baselineProjectedEndIso, doneDate);
    return {
      forecastEndIso: doneDate,
      remainingQty: 0,
      producedQty,
      slippageDays,
      isBehindPlan: false,
      isLateForecast: false,
      actualDailyAvg:
        completedDaysCount > 0 && completedDaysQty > 0 ? completedDaysQty / completedDaysCount : null,
      completedDaysCount,
      paceSource: 'COMPLETED',
    };
  }

  // Case 1: No output logged yet
  if (producedQty <= 0) {
    if (asOfIso <= startDateIso) {
      return {
        forecastEndIso: baselineProjectedEndIso,
        remainingQty,
        producedQty: 0,
        slippageDays: 0,
        isBehindPlan: false,
        isLateForecast: Boolean(exFactoryIso && baselineProjectedEndIso > exFactoryIso),
        actualDailyAvg: null,
        completedDaysCount: 0,
        paceSource: 'BASELINE',
      };
    }
    const slippedRamp = calculateRampUp({
      orderQty: planQty,
      manpower,
      workingHours,
      targetEffPct,
      smvMin,
      learningCurve: curve,
      startDate: asOfIso,
      holidays,
      feedingTimeMin: params.feedingTimeMin ?? 0,
    });
    const forecastEndIso =
      slippedRamp.schedule.length > 0 ? slippedRamp.projectedEndDate : baselineProjectedEndIso;
    const slippageDays = daysDiffIso(baselineProjectedEndIso, forecastEndIso);
    return {
      forecastEndIso,
      remainingQty,
      producedQty: 0,
      slippageDays,
      isBehindPlan: forecastEndIso > baselineProjectedEndIso,
      isLateForecast: Boolean(exFactoryIso && forecastEndIso > exFactoryIso),
      actualDailyAvg: null,
      completedDaysCount: 0,
      paceSource: 'SLIPPED_START',
    };
  }

  // Case 2: Running — project remaining qty starting tomorrow if today already has logs, else today
  const forecastStart = hasLogOnAsOfDate ? addDaysIso(asOfIso, 1) : asOfIso;
  const actualDailyAvg =
    completedDaysCount > 0 && completedDaysQty > 0 ? completedDaysQty / completedDaysCount : null;

  if (actualDailyAvg !== null && actualDailyAvg > 0) {
    const workDaysNeeded = Math.max(1, Math.ceil(remainingQty / actualDailyAvg - EPS));
    const forecastEndIso = advanceWorkingDaysInclusive(forecastStart, workDaysNeeded, holidays);
    const slippageDays = daysDiffIso(baselineProjectedEndIso, forecastEndIso);
    return {
      forecastEndIso,
      remainingQty,
      producedQty,
      slippageDays,
      isBehindPlan: forecastEndIso > baselineProjectedEndIso,
      isLateForecast: Boolean(exFactoryIso && forecastEndIso > exFactoryIso),
      actualDailyAvg,
      completedDaysCount,
      paceSource: 'ACTUAL_PACE',
    };
  }

  // Only partial today output exists — use remaining planned ramp-up (do not extrapolate partial hour)
  const elapsedDays = Math.max(0, workingDaysBetweenIso(startDateIso, asOfIso, holidays));
  const remCurveStart = Math.min(elapsedDays, Math.max(0, curve.length - 1));
  const remainingCurve = curve.slice(remCurveStart);
  const remRamp = calculateRampUp({
    orderQty: remainingQty,
    manpower,
    workingHours,
    targetEffPct,
    smvMin,
    learningCurve: remainingCurve.length > 0 ? remainingCurve : curve,
    startDate: forecastStart,
    holidays,
    feedingTimeMin: 0,
  });
  const forecastEndIso =
    remRamp.schedule.length > 0 ? remRamp.projectedEndDate : baselineProjectedEndIso;
  const slippageDays = daysDiffIso(baselineProjectedEndIso, forecastEndIso);
  return {
    forecastEndIso,
    remainingQty,
    producedQty,
    slippageDays,
    isBehindPlan: forecastEndIso > baselineProjectedEndIso,
    isLateForecast: Boolean(exFactoryIso && forecastEndIso > exFactoryIso),
    actualDailyAvg: null,
    completedDaysCount,
    paceSource: 'PLANNED_REMAINING',
  };
}
