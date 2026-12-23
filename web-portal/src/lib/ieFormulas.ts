/**
 * Pure Industrial Engineering & Planning Formula Engine (TRD v1.1 Section 3).
 * Identical logic to Kotlin IeFormulaEngine.kt.
 * Returns 0 when a denominator is 0; uses 1e-9 tolerance before Math.floor()
 * so floating-point precision never drops exact integers (e.g., 490.0 -> 489).
 */

const EPS = 1e-9;

export const DEFAULT_LEARNING_CURVE = [40, 60, 80, 100];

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

export function grossAvailableMinutes(manpower: number, workingHours: number): number {
  return manpower <= 0 || workingHours <= 0 ? 0 : manpower * workingHours * 60;
}

export function netAvailableMinutes(grossMin: number, nptManMin: number): number {
  return Math.max(0, grossMin - Math.max(0, nptManMin));
}

export function netDailyCapacity(manpower: number, workingHours: number, targetEffPct: number): number {
  return manpower <= 0 || workingHours <= 0 || targetEffPct <= 0
    ? 0
    : (grossAvailableMinutes(manpower, workingHours) * targetEffPct) / 100;
}

export function dailyTarget(
  manpower: number,
  workingHours: number,
  targetEffPct: number,
  curvePct: number,
  smvMin: number,
): number {
  if (smvMin <= 0 || manpower <= 0 || workingHours <= 0 || targetEffPct <= 0 || curvePct <= 0) {
    return 0;
  }
  const raw = (netDailyCapacity(manpower, workingHours, targetEffPct) * (curvePct / 100)) / smvMin;
  return Math.max(0, Math.floor(raw + EPS));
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
  schedule: Array<{ day: number; date: string; curvePct: number; plannedPcs: number; cumulative: number }>;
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
}): RampUpResult {
  const { orderQty, manpower, workingHours, targetEffPct, smvMin, startDate, holidays } = params;
  const curve = params.learningCurve?.length ? params.learningCurve : DEFAULT_LEARNING_CURVE;
  if (orderQty <= 0 || manpower <= 0 || workingHours <= 0 || targetEffPct <= 0 || smvMin <= 0) {
    return { workingDaysRequired: 0, projectedEndDate: startDate, effectiveNetCapacityMin: 0, schedule: [] };
  }
  const baseCap = netDailyCapacity(manpower, workingHours, targetEffPct);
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
      const planned = dailyTarget(manpower, workingHours, targetEffPct, curvePct, smvMin);
      if (planned <= 0) break;
      cumulative += Math.min(planned, orderQty - cumulative);
      totalCapMin += baseCap * (curvePct / 100);
      schedule.push({ day: workDay, date: current, curvePct, plannedPcs: planned, cumulative });
    }
    if (cumulative < orderQty) current = addDaysIso(current, 1);
    guard++;
  }

  return {
    workingDaysRequired: workDay,
    projectedEndDate: schedule[schedule.length - 1]?.date ?? startDate,
    effectiveNetCapacityMin: totalCapMin,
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

export const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
export const fmtNum = (n: number, d = 2) => n.toFixed(d);
export const fmtPct = (n: number, d = 1) => `${n.toFixed(d)}%`;
