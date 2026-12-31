import assert from 'node:assert/strict';
import test from 'node:test';

const EPS = 1e-9;
const basicTime = (o, r) => o * (r / 100);
const calcSmv = (o, r, a) => basicTime(o, r) * (1 + a / 100);
const netCap = (m, h, e) => (m * h * 60 * e) / 100;
const dailyTarget = (m, h, e, c, smv) => Math.floor((netCap(m, h, e) * (c / 100)) / smv + EPS);
const lbe = (smv, m, bct) => (smv / (m * bct)) * 100;
const peakPlanEff = (smv) => (smv <= 14 ? 65 : smv <= 20 ? 55 : 50);
const newLadder = (smv) => (smv < 7 ? [60, 80, 100] : smv < 11 ? [50, 80, 100] : smv <= 20 ? [50, 70, 80, 100] : [40, 60, 80, 100]);
const repeatLadder = (smv) => (smv < 7 ? [80, 100] : smv < 11 ? [70, 100] : smv <= 20 ? [70, 80, 100] : [60, 80, 100]);
const feedingTimeMin = (smv, easyToCritical) => (easyToCritical ? smv * 20 * 1.2 : smv * 20);
const monthlyBudgetHrs = (moHrs, abPct, effPct) => (moHrs * (1 - abPct / 100) * effPct) / 100;

test('Vector 1: SMV = 0.5175', () => {
  assert.ok(Math.abs(calcSmv(0.5, 90, 15) - 0.5175) < 1e-6);
});

test('Vector 2: Net cap 14,700 & daily target 816', () => {
  assert.equal(netCap(35, 10, 70), 14700);
  assert.equal(dailyTarget(35, 10, 70, 100, 18), 816);
});

test('Vector 3: LBE 79.12%, loss 20.88%', () => {
  const val = lbe(18, 35, 0.65);
  assert.ok(Math.abs(val - 79.12) < 0.01);
  assert.ok(Math.abs(100 - val - 20.88) < 0.01);
});

test('Vector 4: Gross 60.00%, Net 63.16%, NPT 5.00%, Prod 2.00', () => {
  const gross = 35 * 10 * 60;
  const net = gross - 1050;
  const earned = 700 * 18;
  assert.ok(Math.abs((earned / gross) * 100 - 60) < 0.01);
  assert.ok(Math.abs((earned / net) * 100 - 63.16) < 0.01);
  assert.ok(Math.abs((1050 / gross) * 100 - 5) < 0.01);
  assert.ok(Math.abs(700 / (35 * 10) - 2) < 0.01);
});

test('Vector 5: Learning curve 326, 490 (1e-9 guard), 653, 816 => 14 wd', () => {
  const curve = [40, 60, 80, 100];
  const dayTargets = curve.map((c) => dailyTarget(35, 10, 70, c, 18));
  assert.deepEqual(dayTargets, [326, 490, 653, 816]);
  let cum = 0;
  let d = 0;
  while (cum < 10000) {
    d++;
    cum += dailyTarget(35, 10, 70, curve[d - 1] ?? 100, 18);
  }
  assert.equal(d, 14);
});

test('Vector 6: Utilization 102.04%', () => {
  const util = (180000 / (12 * 14700)) * 100;
  assert.ok(Math.abs(util - 102.04) < 0.01);
});

test('Vector 7: RFT 93%, Alter 5%, Reject 2%, DHU 9%', () => {
  assert.equal((372 / 400) * 100, 93);
  assert.equal((20 / 400) * 100, 5);
  assert.equal((8 / 400) * 100, 2);
  assert.equal((36 / 400) * 100, 9);
});

test('Planning SOP 1: Peak Plan Eff by SMV (65/55/50) & 3000 @ 65% = 1950', () => {
  assert.equal(peakPlanEff(6.0), 65);
  assert.equal(peakPlanEff(14.0), 65);
  assert.equal(peakPlanEff(18.0), 55);
  assert.equal(peakPlanEff(22.0), 50);
  assert.equal((3000 * peakPlanEff(10.0)) / 100, 1950);
});

test('Planning SOP 2: New & Repeat Style Ladders by SMV range', () => {
  assert.deepEqual(newLadder(6.0), [60, 80, 100]);
  assert.deepEqual(newLadder(9.5), [50, 80, 100]);
  assert.deepEqual(newLadder(18.0), [50, 70, 80, 100]);
  assert.deepEqual(newLadder(24.0), [40, 60, 80, 100]);

  assert.deepEqual(repeatLadder(6.0), [80, 100]);
  assert.deepEqual(repeatLadder(9.5), [70, 100]);
  assert.deepEqual(repeatLadder(18.0), [70, 80, 100]);
  assert.deepEqual(repeatLadder(24.0), [60, 80, 100]);
});

test('Planning SOP 3: Line Feeding Time = SMV * 20 (+20% Easy->Critical)', () => {
  assert.equal(feedingTimeMin(18, false), 360);
  assert.equal(feedingTimeMin(18, true), 432);
});

test('Planning SOP 4: Monthly Capacity Budget Excel Vector (165,480 * 95% * 50% = 78,603)', () => {
  assert.equal(monthlyBudgetHrs(165480, 5, 50), 78603);
});

test('Audit Fix 1: True utilization >100% when required mins exceed ex-factory capacity', () => {
  const reqMin = 10000 * 18; // 180,000 min
  const availBeforeExFactory = 10 * netCap(35, 10, 70); // 10 wd * 14,700 = 147,000 min
  const util = (reqMin / availBeforeExFactory) * 100;
  assert.ok(util > 100);
  assert.ok(Math.abs(util - 122.45) < 0.01);
});

test('Audit Fix 2: Line overlap detection catches overlapping date ranges', () => {
  const plans = [{ id: 'p1', line_id: 'A', start_date: '2026-12-01', projected_end: '2026-12-10' }];
  const overlaps = (list, lineId, s, e) =>
    list.filter((p) => p.line_id === lineId && p.start_date <= e && p.projected_end >= s);
  assert.equal(overlaps(plans, 'A', '2026-12-08', '2026-12-15').length, 1);
  assert.equal(overlaps(plans, 'A', '2026-12-11', '2026-12-15').length, 0);
  assert.equal(overlaps(plans, 'B', '2026-12-05', '2026-12-09').length, 0);
});

test('Audit Fix 3: Shift net hours calculation handles overnight wrap', () => {
  const calc = (start, end, brk) => {
    const pm = (t) => {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    };
    const s = pm(start);
    const e = pm(end);
    const wrap = e <= s;
    return { netHours: Number((((wrap ? e + 1440 - s : e - s) - brk) / 60).toFixed(2)), wrap };
  };
  assert.deepEqual(calc('08:00', '19:00', 60), { netHours: 10, wrap: false });
  assert.deepEqual(calc('22:00', '06:00', 30), { netHours: 7.5, wrap: true });
});

test('Step 2: FULL_DAY summary entries use shift hours; hourly slots use 1h', () => {
  const entryHrs = (slot, shiftHrs = 10) => (slot === 'FULL_DAY' ? (shiftHrs > 0 ? shiftHrs : 10) : 1);
  assert.equal(entryHrs('08:00-09:00', 10), 1);
  assert.equal(entryHrs('FULL_DAY', 10), 10);
  assert.equal(entryHrs('FULL_DAY', 8), 8);
  // Daily summary efficiency check: 700 pcs * 18 SMV / (35M * 10h * 60) = 60.00%
  const gross = 35 * entryHrs('FULL_DAY', 10) * 60;
  const eff = ((700 * 18) / gross) * 100;
  assert.ok(Math.abs(eff - 60.0) < 0.01);
});

test('Step 3: Catch-up requirement and extra OT hours calculation', () => {
  const remainingQty = 2000;
  const remainingWorkingDays = 2;
  const requiredPerDay = Math.ceil(remainingQty / remainingWorkingDays - 1e-9);
  const steadyDailyCap = Math.floor((35 * 10 * 60 * 0.55) / 18 + 1e-9); // 641 pcs/day
  const gapPerDay = requiredPerDay - steadyDailyCap;
  const pcsPerHour = steadyDailyCap / 10;
  const extraOt = Number((gapPerDay / pcsPerHour).toFixed(1));
  assert.equal(requiredPerDay, 1000);
  assert.equal(steadyDailyCap, 641);
  assert.equal(gapPerDay, 359);
  assert.equal(extraOt, 5.6);
});

test('Step 5: End-to-end WIP balances and bottleneck overflow flags', () => {
  const cut = 5000;
  const input = 4200;
  const sewing = 3600;
  const finishing = 3100;
  const packing = 2800;
  const shipment = 2000;
  const orderQty = 10000;
  const cuttingWip = Math.max(0, cut - input);
  const sewingWip = Math.max(0, input - sewing);
  const finishingWip = Math.max(0, sewing - finishing);
  const packingWip = Math.max(0, finishing - packing);
  const readyStock = Math.max(0, packing - shipment);
  assert.equal(cuttingWip, 800);
  assert.equal(sewingWip, 600);
  assert.equal(finishingWip, 500);
  assert.equal(packingWip, 300);
  assert.equal(readyStock, 800);
  assert.equal(cuttingWip + sewingWip + finishingWip + packingWip, 2200);
  assert.equal(orderQty - shipment, 8000);
  assert.equal((shipment / orderQty) * 100, 20);
});

test('Step 6: Machine & Folder Pool availability, utilization, and shortage detection', () => {
  const totalQty = 14;
  const inMaint = 2;
  const obDemand = 10;
  const manualAlloc = 4;
  const available = Math.max(0, totalQty - inMaint); // 12
  const demand = obDemand + manualAlloc; // 14
  const surplus = available - demand; // -2 shortage
  const utilPct = Number(((demand / available) * 100).toFixed(2)); // 116.67%
  assert.equal(available, 12);
  assert.equal(demand, 14);
  assert.equal(surplus, -2);
  assert.equal(surplus < 0, true);
  assert.equal(utilPct, 116.67);
});

test('Phase 2: Peak plan efficiency by tier (Basic 65%, Semi-Critical 55%, Critical 50%)', () => {
  const peakPlanEffByTier = (complexity, fallbackSmv) => {
    const norm = (complexity ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (norm === 'BASIC') return 65;
    if (norm === 'SEMI_CRITICAL' || norm === 'SEMICRITICAL' || norm === 'SEMI_CRIT') return 55;
    if (norm === 'CRITICAL') return 50;
    if (fallbackSmv != null && fallbackSmv > 0) return peakPlanEff(fallbackSmv);
    return 55;
  };

  assert.equal(peakPlanEffByTier('BASIC', 22.0), 65);
  assert.equal(peakPlanEffByTier('SEMI_CRITICAL', 12.0), 55);
  assert.equal(peakPlanEffByTier('CRITICAL', 10.0), 50);
  // ST-1047 (Semi-Critical, 16.5m) consistently resolves to 55%
  assert.equal(peakPlanEffByTier('SEMI_CRITICAL', 16.5), 55);
});

test('Phase 2: Daily target = manpower * shift minutes * efficiency / SMV', () => {
  const dailyTargetFromMinutes = (manpower, shiftMinutes, effPct, smv, curvePct = 100) =>
    Math.floor(((manpower * shiftMinutes * (effPct / 100) * (curvePct / 100)) / smv) + EPS);

  // ST-1047 example: 35M * 600 min * 55% / 16.5 SMV = 700 pcs
  assert.equal(dailyTargetFromMinutes(35, 600, 55, 16.5), 700);
  assert.equal(dailyTarget(35, 10, 55, 100, 16.5), 700);
  // Basic tier example: 35M * 600 min * 65% / 12.0 SMV = 1137 pcs
  assert.equal(dailyTargetFromMinutes(35, 600, 65, 12.0), 1137);
  // Critical tier example: 40M * 600 min * 50% / 22.0 SMV = 545 pcs
  assert.equal(dailyTargetFromMinutes(40, 600, 50, 22.0), 545);
});

test('Phase 3: Workflow rules — OB required for SMV approval, line allocation for production, Running needs allocation + output', () => {
  const canApprove = (ops) => ops.length > 0 && ops.reduce((s, o) => s + o.smv, 0) > 0;
  assert.equal(canApprove([]), false);
  assert.equal(canApprove([{ smv: 4.5 }, { smv: 12.0 }]), true);

  const isAllocated = (plans, lineId, orderId) =>
    plans.some((p) => p.line_id === lineId && p.order_style_id === orderId);
  const plans = [{ line_id: 'line-a', order_style_id: 'ord-1' }];
  assert.equal(isAllocated(plans, 'line-a', 'ord-1'), true);
  assert.equal(isAllocated(plans, 'line-b', 'ord-1'), false);

  const canOrderBeRunning = (plansCount, totalGoodQty) => plansCount > 0 && totalGoodQty > 0;
  const deriveStatus = (orderQty, totalGoodQty, plansCount, hasOps, hasApproved) => {
    if (orderQty > 0 && totalGoodQty >= orderQty) return 'Completed';
    if (canOrderBeRunning(plansCount, totalGoodQty)) return 'Running';
    if (plansCount > 0) return 'Planned';
    if (hasOps || hasApproved) return 'In Planning';
    return 'Open';
  };
  assert.equal(deriveStatus(10000, 0, 1, true, true), 'Planned');
  assert.equal(deriveStatus(10000, 100, 0, true, true), 'In Planning');
  assert.equal(deriveStatus(10000, 100, 1, true, true), 'Running');
  assert.equal(deriveStatus(10000, 10000, 1, true, true), 'Completed');
});

test('Phase 4: Ex-factory red alerts, idle line zero target, and cumulative hourly variance', () => {
  // 1. Idle line must return 0 target
  const activeLineDailyTarget = (hasAllocation, m, h, e, c, smv) =>
    hasAllocation ? dailyTarget(m, h, e, c, smv) : 0;
  assert.equal(activeLineDailyTarget(false, 35, 10, 55, 100, 16.5), 0);
  assert.equal(activeLineDailyTarget(true, 35, 10, 55, 100, 16.5), 700);

  // 2. Cumulative hourly variance compares cumulative actual up to hour N against N * perHourTarget
  const SLOTS = [
    '08:00-09:00', '09:00-10:00', '10:00-11:00', '11:00-12:00',
    '13:00-14:00', '14:00-15:00', '15:00-16:00', '16:00-17:00',
    '17:00-18:00', '18:00-19:00',
  ];
  const shiftHourIndex = (slot) => (slot === 'FULL_DAY' ? null : SLOTS.indexOf(slot) + 1);
  const cumTarget = (perHr, slot, dailyCap) => {
    if (perHr <= 0) return 0;
    const hr = shiftHourIndex(slot);
    if (hr === null) return dailyCap;
    return Math.min(dailyCap, perHr * hr);
  };
  assert.equal(shiftHourIndex('08:00-09:00'), 1);
  assert.equal(shiftHourIndex('10:00-11:00'), 3);
  assert.equal(shiftHourIndex('13:00-14:00'), 5); // skips 12:00-13:00 lunch
  assert.equal(shiftHourIndex('FULL_DAY'), null);
  // Hour 3 (10:00-11:00): perHr = 70, cumTarget = 210, cumActual = 195 => variance = -15
  const hr3Target = cumTarget(70, '10:00-11:00', 700);
  assert.equal(hr3Target, 210);
  assert.equal(195 - hr3Target, -15);
  // Hour 5 (13:00-14:00): perHr = 70, cumTarget = 350, cumActual = 365 => variance = +15
  const hr5Target = cumTarget(70, '13:00-14:00', 700);
  assert.equal(hr5Target, 350);
  assert.equal(365 - hr5Target, 15);

  // 3. Ex-factory risk flags red alert for unallocated near ex-factory, late plan, or overdue
  const evalRisk = ({ orderQty, allocatedQty, exFactory, asOf, maxProjEnd, wdLeft }) => {
    if (exFactory < asOf) return { code: 'OVERDUE', isRedAlert: true };
    if (maxProjEnd && maxProjEnd > exFactory) return { code: 'LATE_PLAN', isRedAlert: true };
    if (allocatedQty <= 0 && wdLeft <= 14) return { code: 'UNALLOCATED_NEAR_EX_FACTORY', isRedAlert: true };
    if (allocatedQty > 0 && allocatedQty < orderQty && wdLeft <= 14) return { code: 'PARTIAL_UNALLOCATED_NEAR_EX_FACTORY', isRedAlert: true };
    if (allocatedQty <= 0) return { code: 'UNALLOCATED', isRedAlert: false };
    return { code: 'ON_SCHEDULE', isRedAlert: false };
  };
  assert.deepEqual(
    evalRisk({ orderQty: 14000, allocatedQty: 0, exFactory: '2027-01-04', asOf: '2026-12-30', wdLeft: 5 }),
    { code: 'UNALLOCATED_NEAR_EX_FACTORY', isRedAlert: true },
  );
  assert.deepEqual(
    evalRisk({ orderQty: 10000, allocatedQty: 10000, exFactory: '2027-01-06', asOf: '2026-12-30', maxProjEnd: '2027-01-12', wdLeft: 7 }),
    { code: 'LATE_PLAN', isRedAlert: true },
  );
  assert.deepEqual(
    evalRisk({ orderQty: 8000, allocatedQty: 0, exFactory: '2026-12-20', asOf: '2026-12-30', wdLeft: -8 }),
    { code: 'OVERDUE', isRedAlert: true },
  );
  assert.deepEqual(
    evalRisk({ orderQty: 9000, allocatedQty: 0, exFactory: '2027-02-15', asOf: '2026-12-30', wdLeft: 38 }),
    { code: 'UNALLOCATED', isRedAlert: false },
  );
});

test('Phase 5: Calendar-based factory capacity and cross-month planned sewing date booking', () => {
  const isFri = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay() === 5;
  const workingDaysInMonth = (y, m, holidays) => {
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    let wd = 0;
    for (let d = 1; d <= days; d++) {
      const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (!isFri(iso) && !holidays.has(iso)) wd++;
    }
    return wd;
  };
  // Dec 2026 has 31 days and 4 Fridays (4, 11, 18, 25) => 27 working days; with 1 holiday (2026-12-16) => 26 wd
  assert.equal(workingDaysInMonth(2026, 12, new Set()), 27);
  assert.equal(workingDaysInMonth(2026, 12, new Set(['2026-12-16'])), 26);
  // Jan 2027 has 31 days and 5 Fridays (1, 8, 15, 22, 29) => 26 working days
  assert.equal(workingDaysInMonth(2027, 1, new Set()), 26);

  // Unified capacity from 2 actual active lines (35M + 40M = 75M), 10h shift, 5% Ab, 55% Eff
  const activeLines = [
    { mp: 35, active: true },
    { mp: 40, active: true },
    { mp: 30, active: false }, // inactive line excluded
  ];
  const totalMp = activeLines.filter((l) => l.active).reduce((s, l) => s + l.mp, 0);
  assert.equal(totalMp, 75);
  const janGrossMo = totalMp * 26 * 10; // 19,500 hrs
  const janNetCap = monthlyBudgetHrs(janGrossMo, 5, 55); // 19,500 * 0.95 * 0.55 = 10,188.75 hrs
  assert.equal(janNetCap, 10188.75);

  // Cross-month order booking: plan starts 2026-12-29 (Tue) for 5,000 pcs on 35M line, SMV 16.5, 55% eff, [50,70,80,100]
  // Dec 29 (D1: 50% -> 350), Dec 30 (D2: 70% -> 490), Dec 31 (D3: 80% -> 560) => 1,400 pcs booked in 2026-12
  // Remaining 3,600 pcs sew in 2027-01 (skipping Fri 2027-01-01)
  const d1 = dailyTarget(35, 10, 55, 50, 16.5);
  const d2 = dailyTarget(35, 10, 55, 70, 16.5);
  const d3 = dailyTarget(35, 10, 55, 80, 16.5);
  assert.deepEqual([d1, d2, d3], [350, 490, 560]);
  const decPcs = d1 + d2 + d3; // 1,400 pcs
  const janPcs = 5000 - decPcs; // 3,600 pcs
  assert.equal(decPcs, 1400);
  assert.equal(janPcs, 3600);
  assert.equal((decPcs * 16.5) / 60, 385); // 385.0 hrs booked in Dec 2026
  assert.equal((janPcs * 16.5) / 60, 990); // 990.0 hrs booked in Jan 2027
});

test('Phase 6 Hard Gates: QC output cap, WIP sequence, Shipment-based Completed, FULL_DAY conflict, Pre-Prod Risk/T&A', () => {
  // Gate 1: QC requires line allocation + sewing output > 0 + cumulative checked <= sewing output
  const validateQc = ({ allocated, sewingQty, alreadyChecked, newChecked }) => {
    if (!allocated) return 'NOT_ALLOCATED';
    if (sewingQty <= 0) return 'NO_SEWING_OUTPUT';
    if (newChecked <= 0) return 'ZERO_CHECKED';
    if (alreadyChecked + newChecked > sewingQty) return 'EXCEEDS_SEWING';
    return 'OK';
  };
  assert.equal(validateQc({ allocated: false, sewingQty: 500, alreadyChecked: 0, newChecked: 100 }), 'NOT_ALLOCATED');
  assert.equal(validateQc({ allocated: true, sewingQty: 0, alreadyChecked: 0, newChecked: 100 }), 'NO_SEWING_OUTPUT');
  assert.equal(validateQc({ allocated: true, sewingQty: 500, alreadyChecked: 450, newChecked: 100 }), 'EXCEEDS_SEWING');
  assert.equal(validateQc({ allocated: true, sewingQty: 500, alreadyChecked: 400, newChecked: 100 }), 'OK');

  // Gate 2: WIP strict sequential chain (CUTTING >= INPUT, SEWING >= FINISHING >= PACKING >= SHIPMENT)
  const checkWipChain = ({ cut, input, sew, finish, pack, ship }) =>
    input <= cut && finish <= sew && pack <= finish && ship <= pack;
  assert.equal(checkWipChain({ cut: 500, input: 600, sew: 400, finish: 300, pack: 200, ship: 100 }), false);
  assert.equal(checkWipChain({ cut: 500, input: 500, sew: 400, finish: 450, pack: 200, ship: 100 }), false);
  assert.equal(checkWipChain({ cut: 500, input: 500, sew: 400, finish: 350, pack: 360, ship: 100 }), false);
  assert.equal(checkWipChain({ cut: 500, input: 500, sew: 400, finish: 350, pack: 300, ship: 310 }), false);
  assert.equal(checkWipChain({ cut: 500, input: 480, sew: 400, finish: 350, pack: 300, ship: 250 }), true);

  // Gate 3: Order becomes Completed ONLY when totalShippedQty >= orderQty (sewing alone stays Running)
  const deriveStatusV2 = ({ orderQty, totalGoodQty, totalShippedQty, plansCount, hasOps, hasApproved }) => {
    if (orderQty > 0 && totalShippedQty >= orderQty) return 'Completed';
    if (plansCount > 0 && totalGoodQty > 0) return 'Running';
    if (plansCount > 0) return 'Planned';
    if (hasOps || hasApproved) return 'In Planning';
    return 'Open';
  };
  assert.equal(
    deriveStatusV2({ orderQty: 1000, totalGoodQty: 1000, totalShippedQty: 0, plansCount: 1, hasOps: true, hasApproved: true }),
    'Running',
  );
  assert.equal(
    deriveStatusV2({ orderQty: 1000, totalGoodQty: 1000, totalShippedQty: 950, plansCount: 1, hasOps: true, hasApproved: true }),
    'Running',
  );
  assert.equal(
    deriveStatusV2({ orderQty: 1000, totalGoodQty: 1000, totalShippedQty: 1000, plansCount: 1, hasOps: true, hasApproved: true }),
    'Completed',
  );

  // Gate 4A: Same-day FULL_DAY vs hourly slot mixing is hard-blocked
  const hasMixedModeConflict = (existingSlots, incomingSlot) => {
    const incomingFull = incomingSlot === 'FULL_DAY';
    return existingSlots.some((s) => (s === 'FULL_DAY') !== incomingFull);
  };
  assert.equal(hasMixedModeConflict(['08:00-09:00', '09:00-10:00'], 'FULL_DAY'), true);
  assert.equal(hasMixedModeConflict(['FULL_DAY'], '10:00-11:00'), true);
  assert.equal(hasMixedModeConflict(['08:00-09:00'], '09:00-10:00'), false);

  // Gate 4B: Pre-production RISK gate or DELAYED T&A milestone blocks line loading
  const isPreProdBlocked = (riskGates, taStatuses) =>
    riskGates.some((g) => g === 'RISK') || taStatuses.some((s) => s === 'DELAYED');
  assert.equal(isPreProdBlocked(['OK', 'RISK', 'OK'], ['DONE']), true);
  assert.equal(isPreProdBlocked(['OK', 'WATCH'], ['DONE', 'DELAYED']), true);
  assert.equal(isPreProdBlocked(['OK', 'WATCH'], ['DONE', 'IN_PROGRESS']), false);
});

test('Gap 1 Hard Gate: Line Input -> Sewing Output link (CUTTING >= INPUT >= SEWING >= FINISHING)', () => {
  const validateSewingAgainstInput = ({ goodQty, inputTotal, otherSewingTotal, finishingTotal = 0, isUpdate = false }) => {
    const proj = otherSewingTotal + goodQty;
    if (goodQty > 0 && inputTotal <= 0) return 'NO_INPUT';
    if (goodQty > 0 && proj > inputTotal) return 'EXCEEDS_INPUT';
    if (isUpdate && finishingTotal > 0 && proj < finishingTotal) return 'BELOW_FINISHING';
    return 'OK';
  };

  // 1. Sewing blocked when Line Input = 0
  assert.equal(validateSewingAgainstInput({ goodQty: 80, inputTotal: 0, otherSewingTotal: 0 }), 'NO_INPUT');
  // 2. Sewing blocked when cumulative sewing exceeds Line Input
  assert.equal(validateSewingAgainstInput({ goodQty: 150, inputTotal: 500, otherSewingTotal: 400 }), 'EXCEEDS_INPUT');
  // 3. Sewing allowed up to exact available Line Input
  assert.equal(validateSewingAgainstInput({ goodQty: 100, inputTotal: 500, otherSewingTotal: 400 }), 'OK');
  // 4. Updating sewing downward below logged Finishing is blocked
  assert.equal(
    validateSewingAgainstInput({ goodQty: 50, inputTotal: 500, otherSewingTotal: 200, finishingTotal: 300, isUpdate: true }),
    'BELOW_FINISHING',
  );

  // 5. Reducing or deleting Line Input below Sewing Output is blocked, while adding Input batches on legacy data is allowed
  const validateInputEdit = ({ nextInput, prevInput, cut, sew }) => {
    if (nextInput > cut) return 'EXCEEDS_CUT';
    if (nextInput < sew && nextInput < prevInput) return 'BELOW_SEWING';
    return 'OK';
  };
  assert.equal(validateInputEdit({ nextInput: 300, prevInput: 600, cut: 1000, sew: 400 }), 'BELOW_SEWING');
  assert.equal(validateInputEdit({ nextInput: 0, prevInput: 600, cut: 1000, sew: 400 }), 'BELOW_SEWING');
  // Legacy recovery: existing sew=500, prevInput=0 -> adding input batch of 300 (cut=1000) must NOT deadlock
  assert.equal(validateInputEdit({ nextInput: 300, prevInput: 0, cut: 1000, sew: 500 }), 'OK');
  assert.equal(validateInputEdit({ nextInput: 600, prevInput: 300, cut: 1000, sew: 500 }), 'OK');
});

test('Gap 2: Day-1 Line Feeding / COT time deduction (with multi-shift spillover)', () => {
  const simulateRamp = ({ orderQty, manpower, hours, effPct, smv, curve, feedingMin = 0 }) => {
    const dayShiftMin = hours * 60;
    let pending = Math.max(0, feedingMin);
    let cum = 0;
    let day = 0;
    const sched = [];
    while (cum < orderQty && day < 200) {
      day++;
      const curvePct = curve[day - 1] ?? curve[curve.length - 1];
      const used = Math.min(dayShiftMin, pending);
      pending -= used;
      const avail = Math.max(0, dayShiftMin - used);
      const planned = avail > 0 ? Math.floor(((manpower * avail * effPct) / 100) * (curvePct / 100) / smv + EPS) : 0;
      if (planned <= 0 && pending <= 0 && used <= 0) break;
      cum += Math.min(planned, orderQty - cum);
      sched.push({ day, used, avail, planned, cum });
    }
    return sched;
  };

  // 1. No feeding (0 min) keeps standard Day-1 target unchanged: 35M, 10h, 55%, SMV 18, curve [50,70,80,100] -> 320 pcs
  const noFeed = simulateRamp({ orderQty: 10000, manpower: 35, hours: 10, effPct: 55, smv: 18, curve: [50, 70, 80, 100], feedingMin: 0 });
  assert.equal(noFeed[0].planned, 320);
  assert.equal(noFeed[0].avail, 600);
  assert.equal(noFeed[1].planned, 449);

  // 2. Feeding 360 min (SMV 18 * 20): Day 1 gets 240 min -> floor(35 * 240 * 0.55 * 0.50 / 18) = 128 pcs; Day 2 gets full 600 min -> 449 pcs
  const withFeed = simulateRamp({ orderQty: 10000, manpower: 35, hours: 10, effPct: 55, smv: 18, curve: [50, 70, 80, 100], feedingMin: 360 });
  assert.equal(withFeed[0].used, 360);
  assert.equal(withFeed[0].avail, 240);
  assert.equal(withFeed[0].planned, 128);
  assert.equal(withFeed[1].used, 0);
  assert.equal(withFeed[1].avail, 600);
  assert.equal(withFeed[1].planned, 449);

  // 3. Spillover when feeding > shift length: 8h (480 min) shift with 528 min Easy->Critical COT (SMV 22 * 20 * 1.2)
  const spill = simulateRamp({ orderQty: 5000, manpower: 40, hours: 8, effPct: 50, smv: 22, curve: [40, 60, 80, 100], feedingMin: 528 });
  assert.equal(spill[0].used, 480);
  assert.equal(spill[0].avail, 0);
  assert.equal(spill[0].planned, 0);
  assert.equal(spill[1].used, 48);
  assert.equal(spill[1].avail, 432);
  assert.ok(spill[1].planned > 0);
  assert.equal(spill[2].used, 0);
  assert.equal(spill[2].avail, 480);
});

test('Gap 3: Dynamic Re-Forecasting on Gantt (projected_end vs live forecast_end)', () => {
  const addDays = (iso, d) => {
    const dt = new Date(`${iso}T12:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + d);
    return dt.toISOString().slice(0, 10);
  };
  const isWorking = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay() !== 5;
  const advWork = (start, n) => {
    let cur = start;
    let c = 0;
    while (c < n) {
      if (isWorking(cur)) {
        c++;
        if (c >= n) return cur;
      }
      cur = addDays(cur, 1);
    }
    return cur;
  };
  const diffDays = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86_400_000);

  // Suppose baseline is 2027-01-05 (Tue) for 5,000 pcs starting 2026-12-28 (Mon)
  // After 2 completed days producing 400 pcs/day (800 pcs total), remaining = 4,200 pcs
  // Needed working days at 400/d = ceil(4200 / 400) = 11 wd from 2026-12-30 (Wed), skipping Fridays Jan 1 & Jan 8
  const workDaysNeeded = Math.ceil((5000 - 800) / 400 - EPS);
  assert.equal(workDaysNeeded, 11);
  const slowEnd = advWork('2026-12-30', workDaysNeeded);
  // 2026-12-30(1), 31(2), Fri Jan 1 off, Jan 2(3), 3(4), 4(5), 5(6), 6(7), 7(8), Fri Jan 8 off, Jan 9(9), 10(10), 11(11)
  assert.equal(slowEnd, '2027-01-11');
  assert.equal(diffDays('2027-01-05', slowEnd), 6); // +6 calendar days slip

  // Faster pace: 1,000 pcs/day -> remaining 3,000 pcs -> 3 wd from 2026-12-30 = 2027-01-02 (ahead of 2027-01-05)
  const fastEnd = advWork('2026-12-30', Math.ceil(3000 / 1000 - EPS));
  assert.equal(fastEnd, '2027-01-02');
  assert.equal(diffDays('2027-01-05', fastEnd), -3); // -3 days ahead
});

test('Gap 4: Daily Actual Working Hours / OT Hours override in entryWorkingHours', () => {
  const entryWorkingHours = (hourSlot, shiftNetHours = 10, actualHours = null) => {
    if (actualHours != null && Number.isFinite(actualHours) && actualHours > 0) return actualHours;
    if (hourSlot === 'FULL_DAY') return shiftNetHours > 0 ? shiftNetHours : 10;
    return 1;
  };
  const grossEff = (pcs, smv, manpower, hrs) => ((pcs * smv) / (manpower * hrs * 60)) * 100;

  // Null actual_hours falls back to shift default for FULL_DAY and 1h for hourly slots
  assert.equal(entryWorkingHours('FULL_DAY', 10, null), 10);
  assert.equal(entryWorkingHours('FULL_DAY', 8, undefined), 8);
  assert.equal(entryWorkingHours('08:00-09:00', 10, null), 1);

  // Explicit actual_hours overrides shift default (e.g. 12h OT or 8h short day)
  assert.equal(entryWorkingHours('FULL_DAY', 10, 12), 12);
  assert.equal(entryWorkingHours('FULL_DAY', 10, 8), 8);
  assert.equal(entryWorkingHours('FULL_DAY', 10, 11.5), 11.5);

  // Invalid values (0 or negative) safely fall back
  assert.equal(entryWorkingHours('FULL_DAY', 10, 0), 10);
  assert.equal(entryWorkingHours('08:00-09:00', 10, -2), 1);

  // Efficiency impact: 600 pcs @ SMV 18, 35M — using 10h default vs real 12h OT
  const eff10 = grossEff(600, 18, 35, entryWorkingHours('FULL_DAY', 10, null));
  const eff12 = grossEff(600, 18, 35, entryWorkingHours('FULL_DAY', 10, 12));
  assert.ok(eff10 > 51 && eff10 < 52); // overstated ~51.4%
  assert.ok(eff12 > 42 && eff12 < 43); // true OT-adjusted ~42.9%
  assert.ok(eff12 < eff10);
});

test('Gap 5: Cut-to-Ship %, Excess Cut >105% warning, and QC Reject shortfall impact', () => {
  const computeGap5 = ({ orderQty, cut, shipment, rejectQty = 0 }) => {
    const cutPct = orderQty > 0 ? (cut / orderQty) * 100 : 0;
    const cutToShipPct = cut > 0 ? (shipment / cut) * 100 : 0;
    const cutToShipLossQty = Math.max(0, cut - shipment);
    const isExcessCut = orderQty > 0 && cutPct > 105 + EPS;
    const excessCutQty = orderQty > 0 ? Math.max(0, Math.round(cut - orderQty)) : 0;
    const rejectPctOfCut = cut > 0 ? (rejectQty / cut) * 100 : 0;
    const netSellableAfterReject = Math.max(0, cut - rejectQty);
    const effectiveShortfallRisk = orderQty > 0 && cut >= orderQty && netSellableAfterReject < orderQty;
    const shortfallRiskQty = effectiveShortfallRisk ? orderQty - netSellableAfterReject : 0;
    return { cutPct, cutToShipPct, cutToShipLossQty, isExcessCut, excessCutQty, rejectPctOfCut, netSellableAfterReject, effectiveShortfallRisk, shortfallRiskQty };
  };

  // 1. Normal 105% boundary (NOT excess cut)
  const exact105 = computeGap5({ orderQty: 1000, cut: 1050, shipment: 1000, rejectQty: 20 });
  assert.equal(exact105.isExcessCut, false);
  assert.equal(exact105.effectiveShortfallRisk, false);
  assert.equal(exact105.netSellableAfterReject, 1030);
  assert.ok(Math.abs(exact105.cutToShipPct - 95.238) < 0.01);

  // 2. Excess cut >105% warning
  const excess = computeGap5({ orderQty: 1000, cut: 1080, shipment: 990, rejectQty: 10 });
  assert.equal(excess.isExcessCut, true);
  assert.equal(excess.excessCutQty, 80);
  assert.equal(excess.cutToShipLossQty, 90);

  // 3. Reject shortfall risk: PO 1,000, Cut 1,030 (normal), Reject 45 -> net 985 < 1,000 -> -15 pcs shortfall risk
  const shortfall = computeGap5({ orderQty: 1000, cut: 1030, shipment: 985, rejectQty: 45 });
  assert.equal(shortfall.isExcessCut, false);
  assert.equal(shortfall.effectiveShortfallRisk, true);
  assert.equal(shortfall.shortfallRiskQty, 15);
  assert.equal(shortfall.netSellableAfterReject, 985);
  assert.ok(Math.abs(shortfall.cutToShipPct - 95.631) < 0.01);
  assert.ok(Math.abs(shortfall.rejectPctOfCut - 4.369) < 0.01);

  // 4. Partial daily cutting (e.g., 2,000 / 10,000) must NOT trigger false shortfall risk
  const partial = computeGap5({ orderQty: 10000, cut: 2000, shipment: 0, rejectQty: 0 });
  assert.equal(partial.effectiveShortfallRisk, false);
  assert.equal(partial.shortfallRiskQty, 0);
  const partialWithRej = computeGap5({ orderQty: 10000, cut: 2000, shipment: 0, rejectQty: 25 });
  assert.equal(partialWithRej.effectiveShortfallRisk, false);
  assert.equal(partialWithRej.shortfallRiskQty, 0);
});

