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

