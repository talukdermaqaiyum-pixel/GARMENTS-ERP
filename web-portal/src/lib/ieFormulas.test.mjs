import assert from 'node:assert/strict';
import test from 'node:test';

const EPS = 1e-9;
const basicTime = (o, r) => o * (r / 100);
const calcSmv = (o, r, a) => basicTime(o, r) * (1 + a / 100);
const netCap = (m, h, e) => (m * h * 60 * e) / 100;
const dailyTarget = (m, h, e, c, smv) => Math.floor((netCap(m, h, e) * (c / 100)) / smv + EPS);
const lbe = (smv, m, bct) => (smv / (m * bct)) * 100;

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
