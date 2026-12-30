import {
  FULL_DAY_SLOT,
  addDaysIso,
  calculateRampUp,
  capacityUtilizationPct,
  directManpower,
  isWorkingDayIso,
  lineFeedingTimeMinutes,
  peakPlanEffByTier,
  planCapacityBeforeExFactoryMin,
  requiredMinutes,
  standardPlanningLadder,
} from '../lib/ieFormulas';
import type {
  ErpDataset,
  MachineAsset,
  PoColorSize,
  Profile,
  QcInspection,
  RiskAnalysisItem,
  SamplePlanItem,
  TaMilestone,
  UserLineAssignment,
  WipStageLog,
} from '../types/erp';

/** Local calendar date in YYYY-MM-DD (avoids UTC midnight-to-06:00 date shift in UTC+6). */
export function localTodayIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const TODAY_ISO = localTodayIso();

export const SEEDED_PROFILES: Profile[] = [
  { user_id: 'usr-admin', email: 'admin@factory.com', full_name: 'Rahim Uddin (DGM)', role: 'admin', active: true },
  { user_id: 'usr-planner', email: 'planner@factory.com', full_name: 'Nusrat Jahan', role: 'planner', active: true },
  { user_id: 'usr-ie', email: 'ie@factory.com', full_name: 'Tanvir Ahmed', role: 'ie', active: true },
  { user_id: 'usr-sup', email: 'supervisor@factory.com', full_name: 'Kamrul Hasan (Line A)', role: 'supervisor', active: true },
  { user_id: 'usr-qc', email: 'qc@factory.com', full_name: 'Farhana Akter (QC)', role: 'qc', active: true },
  { user_id: 'usr-viewer', email: 'viewer@factory.com', full_name: 'Board Viewer', role: 'viewer', active: true },
  { user_id: 'usr-pending', email: 'new.user@factory.com', full_name: 'Sadia Islam', role: 'viewer', active: false },
];

export const DEFECT_CATALOG = [
  'Broken Stitch',
  'Skip Stitch',
  'Open Seam',
  'Puckering',
  'Oil Stain',
  'Uneven Hem',
  'Needle Cut',
  'Shade Variation',
];

export const NPT_REASON_CATALOG = [
  'Machine Breakdown',
  'Bundle Waiting',
  'Thread Breakage',
  'Style Changeover / Feeding',
  'Power Interruption',
  'Quality Rework',
];

export function buildSeedDataset(): ErpDataset {
  const holidays = [
    { id: 'hol-1', date: addDaysIso(TODAY_ISO, 9), name: 'Victory Day' },
    { id: 'hol-2', date: addDaysIso(TODAY_ISO, 22), name: 'Maintenance Shutdown' },
  ];
  const holidaySet = new Set(holidays.map((h) => h.date));

  const lines = [
    { id: 'line-a', code: 'A', floor_id: 'floor-1f', machines: 38, std_operators: 30, std_helpers: 5, active: true },
    { id: 'line-b', code: 'B', floor_id: 'floor-1f', machines: 42, std_operators: 34, std_helpers: 6, active: true },
    { id: 'line-c', code: 'C', floor_id: 'floor-2f', machines: 44, std_operators: 36, std_helpers: 6, active: true },
    { id: 'line-d', code: 'D', floor_id: 'floor-2f', machines: 40, std_operators: 32, std_helpers: 6, active: true },
  ];

  const shifts = [
    { id: 'shift-day', name: 'Day Shift (Base 8h)', start_time: '08:00', end_time: '17:00', break_min: 60, net_hours: 8, crosses_midnight: false, active: true },
    { id: 'shift-ot', name: 'Day + 2h OT (10h)', start_time: '08:00', end_time: '19:00', break_min: 60, net_hours: 10, crosses_midnight: false, active: true },
    { id: 'shift-eve', name: 'Evening Shift (3h)', start_time: '19:00', end_time: '22:30', break_min: 30, net_hours: 3, crosses_midnight: false, active: true },
    { id: 'shift-12h', name: 'Extended OT (11h — Warning)', start_time: '08:00', end_time: '20:00', break_min: 60, net_hours: 11, crosses_midnight: false, active: true },
  ];

  const orders = [
    { id: 'ord-1', buyer: 'Northstar Apparel', style_id: 'ST-1045', po_no: 'PO-7788', item_category: 'Woven Shirt', commodity: 'WOVEN' as const, complexity: 'SEMI_CRITICAL' as const, colors: 'Navy / White / Sky', qty: 10000, ex_factory: addDaysIso(TODAY_ISO, 16), gsm: 0, dia: 0, loss_pct: 0, body_area_m2: 0.85, status: 'Running' as const },
    { id: 'ord-2', buyer: 'Zara Ltd', style_id: 'ST-1046', po_no: 'PO-7789', item_category: 'Cargo Trousers', commodity: 'WOVEN' as const, complexity: 'CRITICAL' as const, colors: 'Olive / Khaki', qty: 12500, ex_factory: addDaysIso(TODAY_ISO, 18), gsm: 0, dia: 0, loss_pct: 0, body_area_m2: 0.85, status: 'Running' as const },
    { id: 'ord-3', buyer: 'H&M Studio', style_id: 'ST-1047', po_no: 'PO-7790', item_category: '5-Pkt Basic Pant', commodity: 'WOVEN' as const, complexity: 'BASIC' as const, colors: 'Indigo / Black', qty: 14000, ex_factory: addDaysIso(TODAY_ISO, 15), gsm: 0, dia: 0, loss_pct: 0, body_area_m2: 0.85, status: 'Running' as const },
    { id: 'ord-4', buyer: 'Next Wear', style_id: 'ST-1048', po_no: 'PO-7791', item_category: 'Pique Polo', commodity: 'KNIT' as const, complexity: 'BASIC' as const, colors: 'Maroon / Charcoal', qty: 8500, ex_factory: addDaysIso(TODAY_ISO, 25), gsm: 220, dia: 36, loss_pct: 6, body_area_m2: 0.88, status: 'Planned' as const },
    { id: 'ord-5', buyer: 'Uniqlo Basic', style_id: 'ST-1049', po_no: 'PO-7792', item_category: 'Poplin Shirt', commodity: 'WOVEN' as const, complexity: 'SEMI_CRITICAL' as const, colors: 'White / Ice Blue', qty: 9000, ex_factory: addDaysIso(TODAY_ISO, 30), gsm: 0, dia: 0, loss_pct: 0, body_area_m2: 0.85, status: 'Open' as const },
  ];

  // Auto-aligned with Production & Planning Dept Standards: Peak Plan Eff% by tier (Basic 65% / Semi-Critical 55% / Critical 50%)
  const standards = [
    { id: 'std-1', order_style_id: 'ord-1', version: 1, smv: 18.0, target_eff: peakPlanEffByTier(orders[0].complexity, 18.0), learning_curve: standardPlanningLadder(18.0, false), cot_min: Math.round(lineFeedingTimeMinutes(18.0, false)), status: 'APPROVED' as const, approved_by: 'Tanvir Ahmed', approved_at: `${TODAY_ISO} 08:15:00` },
    { id: 'std-2', order_style_id: 'ord-2', version: 1, smv: 22.0, target_eff: peakPlanEffByTier(orders[1].complexity, 22.0), learning_curve: standardPlanningLadder(22.0, false), cot_min: Math.round(lineFeedingTimeMinutes(22.0, true)), status: 'APPROVED' as const, approved_by: 'Tanvir Ahmed', approved_at: `${TODAY_ISO} 08:20:00` },
    { id: 'std-3', order_style_id: 'ord-3', version: 1, smv: 12.0, target_eff: peakPlanEffByTier(orders[2].complexity, 12.0), learning_curve: standardPlanningLadder(12.0, true), cot_min: Math.round(lineFeedingTimeMinutes(12.0, false)), status: 'APPROVED' as const, approved_by: 'Tanvir Ahmed', approved_at: `${TODAY_ISO} 08:25:00` },
    { id: 'std-4', order_style_id: 'ord-4', version: 1, smv: 9.5, target_eff: peakPlanEffByTier(orders[3].complexity, 9.5), learning_curve: standardPlanningLadder(9.5, false), cot_min: Math.round(lineFeedingTimeMinutes(9.5, false)), status: 'APPROVED' as const, approved_by: 'Tanvir Ahmed', approved_at: `${TODAY_ISO} 08:30:00` },
    { id: 'std-5', order_style_id: 'ord-5', version: 1, smv: 17.5, target_eff: peakPlanEffByTier(orders[4].complexity, 17.5), learning_curve: standardPlanningLadder(17.5, false), cot_min: Math.round(lineFeedingTimeMinutes(17.5, false)), status: 'DRAFT' as const, approved_by: null, approved_at: null },
  ];

  // Exact sum = 18.00 min across 35 direct manpower (30 op + 5 helper), with Critical Operations flagged
  const operations = [
    { id: 'ob-1', standard_id: 'std-1', seq: 1, name: 'Collar Join & Topstitch', machine: 'SNLS', smv: 2.15, workers: 4, is_critical: true },
    { id: 'ob-2', standard_id: 'std-1', seq: 2, name: 'Cuff Making & Hem', machine: 'SNLS', smv: 1.85, workers: 4, is_critical: false },
    { id: 'ob-3', standard_id: 'std-1', seq: 3, name: 'Front Placket Attach', machine: 'DNLS', smv: 1.95, workers: 3, is_critical: true },
    { id: 'ob-4', standard_id: 'std-1', seq: 4, name: 'Pocket Set & Bartack', machine: 'SNLS', smv: 1.60, workers: 3, is_critical: false },
    { id: 'ob-5', standard_id: 'std-1', seq: 5, name: 'Shoulder Join & Topstitch', machine: '4T OL', smv: 1.45, workers: 3, is_critical: false },
    { id: 'ob-6', standard_id: 'std-1', seq: 6, name: 'Sleeve Attach', machine: '5T OL', smv: 2.20, workers: 4, is_critical: true },
    { id: 'ob-7', standard_id: 'std-1', seq: 7, name: 'Side Seam Close', machine: 'FOFA', smv: 2.10, workers: 4, is_critical: false },
    { id: 'ob-8', standard_id: 'std-1', seq: 8, name: 'Bottom Hem', machine: 'SNLS', smv: 1.35, workers: 3, is_critical: false },
    { id: 'ob-9', standard_id: 'std-1', seq: 9, name: 'Buttonhole & Attach', machine: 'BH/BA', smv: 1.85, workers: 3, is_critical: false },
    { id: 'ob-10', standard_id: 'std-1', seq: 10, name: 'Thread Trim & Check (Helper)', machine: 'Manual', smv: 1.50, workers: 4, is_critical: false },
    // std-2 (Cargo Trousers, sum = 22.00 min)
    { id: 'ob-11', standard_id: 'std-2', seq: 1, name: 'Front Fly & Zipper Set', machine: 'SNLS', smv: 4.50, workers: 8, is_critical: true },
    { id: 'ob-12', standard_id: 'std-2', seq: 2, name: 'Cargo Bellow Pocket Attach', machine: 'DNLS', smv: 5.50, workers: 10, is_critical: true },
    { id: 'ob-13', standard_id: 'std-2', seq: 3, name: 'Inseam & Outseam Join', machine: '5T OL', smv: 4.50, workers: 8, is_critical: false },
    { id: 'ob-14', standard_id: 'std-2', seq: 4, name: 'Waistband & Belt Loops', machine: 'Kansas', smv: 4.50, workers: 8, is_critical: false },
    { id: 'ob-15', standard_id: 'std-2', seq: 5, name: 'Bottom Hem, Bartack & Trim', machine: 'Bartack', smv: 3.00, workers: 6, is_critical: false },
    // std-3 (5-Pkt Basic Pant, sum = 12.00 min)
    { id: 'ob-16', standard_id: 'std-3', seq: 1, name: 'Front & Back Pocket Set', machine: 'DNLS', smv: 3.50, workers: 12, is_critical: false },
    { id: 'ob-17', standard_id: 'std-3', seq: 2, name: 'Fly & Rise Join', machine: '5T OL', smv: 3.00, workers: 10, is_critical: true },
    { id: 'ob-18', standard_id: 'std-3', seq: 3, name: 'Side Seam & Inseam Close', machine: 'FOFA', smv: 3.00, workers: 10, is_critical: false },
    { id: 'ob-19', standard_id: 'std-3', seq: 4, name: 'Waistband, Hem & Helper Trim', machine: 'SNLS', smv: 2.50, workers: 10, is_critical: false },
    // std-4 (Pique Polo, sum = 9.50 min)
    { id: 'ob-20', standard_id: 'std-4', seq: 1, name: 'Polo Placket & Collar Attach', machine: 'SNLS', smv: 3.25, workers: 12, is_critical: true },
    { id: 'ob-21', standard_id: 'std-4', seq: 2, name: 'Shoulder & Sleeve Attach', machine: '4T OL', smv: 2.75, workers: 11, is_critical: false },
    { id: 'ob-22', standard_id: 'std-4', seq: 3, name: 'Side Seam, Hem & Trim', machine: 'Flatlock', smv: 3.50, workers: 15, is_critical: false },
  ];

  const f1 = Math.round(lineFeedingTimeMinutes(18, false));
  const f2 = Math.round(lineFeedingTimeMinutes(22, true));
  const f3 = Math.round(lineFeedingTimeMinutes(12, false));
  const f4 = Math.round(lineFeedingTimeMinutes(9.5, false));

  const r1 = calculateRampUp({ orderQty: 10000, manpower: 35, workingHours: 10, targetEffPct: standards[0].target_eff, smvMin: 18, learningCurve: standards[0].learning_curve, startDate: addDaysIso(TODAY_ISO, -3), holidays: holidaySet, feedingTimeMin: f1 });
  const r2 = calculateRampUp({ orderQty: 12500, manpower: 40, workingHours: 10, targetEffPct: standards[1].target_eff, smvMin: 22, learningCurve: standards[1].learning_curve, startDate: TODAY_ISO, holidays: holidaySet, feedingTimeMin: f2 });
  const r3 = calculateRampUp({ orderQty: 14000, manpower: 42, workingHours: 10, targetEffPct: standards[2].target_eff, smvMin: 12, learningCurve: standards[2].learning_curve, startDate: addDaysIso(TODAY_ISO, -2), holidays: holidaySet, feedingTimeMin: f3 });
  const r4 = calculateRampUp({ orderQty: 8500, manpower: 38, workingHours: 8, targetEffPct: standards[3].target_eff, smvMin: 9.5, learningCurve: standards[3].learning_curve, startDate: addDaysIso(TODAY_ISO, 2), holidays: holidaySet, feedingTimeMin: f4 });

  const calcUtil = (
    orderQty: number,
    smv: number,
    startDate: string,
    exFactory: string,
    manpower: number,
    workingHours: number,
    effPct: number,
    curve: number[],
    fallbackCap: number,
    feedingTimeMin: number,
  ) => {
    const req = requiredMinutes(orderQty, smv);
    const cap = planCapacityBeforeExFactoryMin({
      startDate,
      exFactory,
      manpower,
      workingHours,
      targetEffPct: effPct,
      learningCurve: curve,
      holidays: holidaySet,
      feedingTimeMin,
    });
    return Number(capacityUtilizationPct(req, cap > 0 ? cap : fallbackCap).toFixed(2));
  };

  const p1Start = addDaysIso(TODAY_ISO, -3);
  const p2Start = TODAY_ISO;
  const p3Start = addDaysIso(TODAY_ISO, -2);
  const p4Start = addDaysIso(TODAY_ISO, 2);

  const plans = [
    {
      id: 'plan-1', line_id: 'line-a', order_style_id: 'ord-1', standard_id: 'std-1', shift_id: 'shift-ot',
      start_date: p1Start, qty: 10000, projected_end: r1.projectedEndDate,
      utilization_pct: calcUtil(10000, 18, p1Start, orders[0].ex_factory, directManpower(30, 5), 10, standards[0].target_eff, standards[0].learning_curve, r1.effectiveNetCapacityMin, f1),
      is_repeat_style: false, changeover_type: 'STANDARD' as const, feeding_time_min: f1, prev_balance_shifted: false,
    },
    {
      id: 'plan-2', line_id: 'line-b', order_style_id: 'ord-2', standard_id: 'std-2', shift_id: 'shift-ot',
      start_date: p2Start, qty: 12500, projected_end: r2.projectedEndDate,
      utilization_pct: calcUtil(12500, 22, p2Start, orders[1].ex_factory, directManpower(34, 6), 10, standards[1].target_eff, standards[1].learning_curve, r2.effectiveNetCapacityMin, f2),
      is_repeat_style: false, changeover_type: 'EASY_TO_CRITICAL' as const, feeding_time_min: f2, prev_balance_shifted: true,
    },
    {
      id: 'plan-3', line_id: 'line-c', order_style_id: 'ord-3', standard_id: 'std-3', shift_id: 'shift-ot',
      start_date: p3Start, qty: 14000, projected_end: r3.projectedEndDate,
      utilization_pct: calcUtil(14000, 12, p3Start, orders[2].ex_factory, directManpower(36, 6), 10, standards[2].target_eff, standards[2].learning_curve, r3.effectiveNetCapacityMin, f3),
      is_repeat_style: true, changeover_type: 'STANDARD' as const, feeding_time_min: f3, prev_balance_shifted: false,
    },
    {
      id: 'plan-4', line_id: 'line-d', order_style_id: 'ord-4', standard_id: 'std-4', shift_id: 'shift-day',
      start_date: p4Start, qty: 8500, projected_end: r4.projectedEndDate,
      utilization_pct: calcUtil(8500, 9.5, p4Start, orders[3].ex_factory, directManpower(32, 6), 8, standards[3].target_eff, standards[3].learning_curve, r4.effectiveNetCapacityMin, f4),
      is_repeat_style: false, changeover_type: 'STANDARD' as const, feeding_time_min: f4, prev_balance_shifted: false,
    },
  ];

  // Prior-day FULL_DAY history so Dashboard 6-day trend & Plan vs Actual board show realistic multi-day progress
  const priorDailyProduction = [
    ...r1.schedule
      .filter((row) => row.date < TODAY_ISO && isWorkingDayIso(row.date, holidaySet))
      .map((row, idx) => ({
        id: `prod-hist-a-${idx}`,
        client_sync_id: `sync-hist-a-${idx}`,
        line_id: lines[0].id,
        order_style_id: 'ord-1',
        date: row.date,
        hour_slot: FULL_DAY_SLOT,
        good_qty: Math.round(row.plannedPcs * (idx === 0 ? 0.94 : 0.98)),
        operators: lines[0].std_operators,
        helpers: lines[0].std_helpers,
        npt_min: idx === 0 ? 180 : 90,
        npt_reason_name: idx === 0 ? 'Style Changeover / Feeding' : 'Machine Breakdown',
        remarks: 'Prior day summary',
        version: 1,
        sync_status: 'SYNCED' as const,
      })),
    ...r3.schedule
      .filter((row) => row.date < TODAY_ISO && isWorkingDayIso(row.date, holidaySet))
      .map((row, idx) => ({
        id: `prod-hist-c-${idx}`,
        client_sync_id: `sync-hist-c-${idx}`,
        line_id: lines[2].id,
        order_style_id: 'ord-3',
        date: row.date,
        hour_slot: FULL_DAY_SLOT,
        good_qty: Math.round(row.plannedPcs * (idx === 0 ? 0.9 : 0.96)),
        operators: lines[2].std_operators,
        helpers: lines[2].std_helpers,
        npt_min: idx === 0 ? 210 : 100,
        npt_reason_name: idx === 0 ? 'Bundle Waiting' : 'Thread Breakage',
        remarks: 'Prior day summary',
        version: 1,
        sync_status: 'SYNCED' as const,
      })),
  ];

  const slots = ['08:00-09:00', '09:00-10:00', '10:00-11:00', '11:00-12:00', '13:00-14:00', '14:00-15:00'];
  const reasons = ['Machine Breakdown', 'Bundle Waiting', 'Thread Breakage', 'Quality Rework'];
  const seedMatrix = [
    { line: lines[0], ord: 'ord-1', qtys: [78, 82, 80, 74, 84, 79], npts: [0, 0, 35, 120, 0, 40] },
    { line: lines[1], ord: 'ord-2', qtys: [66, 70, 68, 72, 65, 69], npts: [60, 0, 50, 0, 80, 20] },
    { line: lines[2], ord: 'ord-3', qtys: [102, 108, 104, 110, 106, 98], npts: [0, 0, 25, 0, 0, 70] },
  ];

  const production = [
    ...priorDailyProduction,
    ...seedMatrix.flatMap((m, li) =>
      slots.map((slot, si) => ({
        id: `prod-${li}-${si}`,
        client_sync_id: `sync-${li}-${si}`,
        line_id: m.line.id,
        order_style_id: m.ord,
        date: TODAY_ISO,
        hour_slot: slot,
        good_qty: m.qtys[si],
        operators: m.line.std_operators,
        helpers: m.line.std_helpers,
        npt_min: m.npts[si],
        npt_reason_name: m.npts[si] > 0 ? reasons[(li + si) % reasons.length] : null,
        remarks: m.npts[si] >= 80 ? 'Mechanic resolved' : '',
        version: 1,
        sync_status: 'SYNCED' as const,
      })),
    ),
  ];

  const qc: QcInspection[] = [
    { id: 'qc-1', client_sync_id: 'qc-sync-1', line_id: 'line-a', order_style_id: 'ord-1', date: TODAY_ISO, hour_slot: '09:00-10:00', checked: 400, pass_qty: 372, alter_qty: 20, reject_qty: 8, defects: { 'Broken Stitch': 14, 'Skip Stitch': 9, 'Open Seam': 7, 'Oil Stain': 4, Puckering: 2 }, version: 1 },
    { id: 'qc-2', client_sync_id: 'qc-sync-2', line_id: 'line-b', order_style_id: 'ord-2', date: TODAY_ISO, hour_slot: '10:00-11:00', checked: 250, pass_qty: 236, alter_qty: 11, reject_qty: 3, defects: { 'Open Seam': 7, 'Broken Stitch': 6, 'Uneven Hem': 3, Puckering: 2 }, version: 1 },
    { id: 'qc-3', client_sync_id: 'qc-sync-3', line_id: 'line-c', order_style_id: 'ord-3', date: TODAY_ISO, hour_slot: '11:00-12:00', checked: 320, pass_qty: 306, alter_qty: 10, reject_qty: 4, defects: { 'Skip Stitch': 6, 'Broken Stitch': 5, 'Oil Stain': 4 }, version: 1 },
  ];

  const taMilestones: TaMilestone[] = [
    { id: 'ta-1', order_style_id: 'ord-1', seq: 1, activity: 'Order Confirmation & BOM Freeze', dependencies: 'Buyer PO', offset_days: -30, calendar_date: addDaysIso(TODAY_ISO, -14), revised_date: null, status: 'DONE', remarks: 'Signed off by Merchandising', responsible: 'Merchandising' },
    { id: 'ta-2', order_style_id: 'ord-1', seq: 2, activity: 'PP Sample Submission & Approval', dependencies: 'Fit Approval', offset_days: -21, calendar_date: addDaysIso(TODAY_ISO, -8), revised_date: addDaysIso(TODAY_ISO, -7), status: 'DONE', remarks: 'Approved with collar stitch comment', responsible: 'Sample Room' },
    { id: 'ta-3', order_style_id: 'ord-1', seq: 3, activity: 'Bulk Fabric & Trims In-House', dependencies: 'Fabric Inspection', offset_days: -14, calendar_date: addDaysIso(TODAY_ISO, -5), revised_date: null, status: 'DONE', remarks: '4-point inspection passed', responsible: 'Store / Fabric' },
    { id: 'ta-4', order_style_id: 'ord-1', seq: 4, activity: 'Cutting Input & Size-Set Check', dependencies: 'PP Approval + Fabric', offset_days: -7, calendar_date: addDaysIso(TODAY_ISO, -4), revised_date: null, status: 'DONE', remarks: '100% bundles numbered', responsible: 'Cutting Manager' },
    { id: 'ta-5', order_style_id: 'ord-1', seq: 5, activity: 'Sewing Line Feeding & Critical Ops Setup', dependencies: 'OB & Folder Ready', offset_days: -3, calendar_date: addDaysIso(TODAY_ISO, -3), revised_date: null, status: 'IN_PROGRESS', remarks: '360 min feeding target tracked', responsible: 'IE & Production' },
    { id: 'ta-6', order_style_id: 'ord-1', seq: 6, activity: 'Final Buyer Inspection & Ex-Factory', dependencies: 'Finishing & Packing', offset_days: 0, calendar_date: addDaysIso(TODAY_ISO, 16), revised_date: null, status: 'PENDING', remarks: 'AQL 2.5 final audit scheduled', responsible: 'QA / Logistics' },
    { id: 'ta-7', order_style_id: 'ord-2', seq: 1, activity: 'Cargo Pocket Folder & Template Prep', dependencies: 'OB Critical Flag', offset_days: -10, calendar_date: addDaysIso(TODAY_ISO, -1), revised_date: addDaysIso(TODAY_ISO, 1), status: 'DELAYED', remarks: 'Special welt folder +20% setup needed', responsible: 'Maintenance / IE' },
    { id: 'ta-8', order_style_id: 'ord-2', seq: 2, activity: 'Bulk Trims (Metal Snap & Zipper) In-House', dependencies: 'Trim Card', offset_days: -7, calendar_date: TODAY_ISO, revised_date: null, status: 'IN_PROGRESS', remarks: '85% arrived, balance tomorrow AM', responsible: 'Procurement' },
  ];

  const riskAnalysis: RiskAnalysisItem[] = [
    { id: 'rk-1', line_id: 'line-a', slot_type: 'RUNNING', order_style_id: 'ord-1', bpcd: addDaysIso(TODAY_ISO, -5), pcd: addDaysIso(TODAY_ISO, -4), sew_start: addDaysIso(TODAY_ISO, -3), sew_complete: r1.projectedEndDate, ship_date: orders[0].ex_factory, pattern_status: 'OK', sample_status: 'OK', fabrics_status: 'OK', accessories_status: 'OK', machines_folders_status: 'OK', special_ops_status: 'OK', emb_print_status: 'OK', remarks: 'Running smoothly on Day 4 (100% ladder)' },
    { id: 'rk-2', line_id: 'line-a', slot_type: 'NEXT_1', order_style_id: 'ord-5', bpcd: addDaysIso(TODAY_ISO, 10), pcd: addDaysIso(TODAY_ISO, 12), sew_start: addDaysIso(TODAY_ISO, 14), sew_complete: addDaysIso(TODAY_ISO, 27), ship_date: orders[4].ex_factory, pattern_status: 'OK', sample_status: 'WATCH', fabrics_status: 'OK', accessories_status: 'WATCH', machines_folders_status: 'PENDING', special_ops_status: 'PENDING', emb_print_status: 'OK', remarks: 'IE SMV still DRAFT; button shade approval pending' },
    { id: 'rk-3', line_id: 'line-b', slot_type: 'RUNNING', order_style_id: 'ord-2', bpcd: addDaysIso(TODAY_ISO, -2), pcd: addDaysIso(TODAY_ISO, -1), sew_start: TODAY_ISO, sew_complete: r2.projectedEndDate, ship_date: orders[1].ex_factory, pattern_status: 'OK', sample_status: 'OK', fabrics_status: 'OK', accessories_status: 'WATCH', machines_folders_status: 'RISK', special_ops_status: 'RISK', emb_print_status: 'OK', remarks: 'Easy->Critical changeover (+20% feeding = 528m); cargo welt folder under setup' },
    { id: 'rk-4', line_id: 'line-c', slot_type: 'RUNNING', order_style_id: 'ord-3', bpcd: addDaysIso(TODAY_ISO, -4), pcd: addDaysIso(TODAY_ISO, -3), sew_start: addDaysIso(TODAY_ISO, -2), sew_complete: r3.projectedEndDate, ship_date: orders[2].ex_factory, pattern_status: 'OK', sample_status: 'OK', fabrics_status: 'OK', accessories_status: 'OK', machines_folders_status: 'OK', special_ops_status: 'OK', emb_print_status: 'OK', remarks: 'Repeat style within 6 weeks -> accelerated 70/80/100 ladder' },
    { id: 'rk-5', line_id: 'line-d', slot_type: 'NEXT_1', order_style_id: 'ord-4', bpcd: TODAY_ISO, pcd: addDaysIso(TODAY_ISO, 1), sew_start: addDaysIso(TODAY_ISO, 2), sew_complete: r4.projectedEndDate, ship_date: orders[3].ex_factory, pattern_status: 'OK', sample_status: 'OK', fabrics_status: 'OK', accessories_status: 'OK', machines_folders_status: 'WATCH', special_ops_status: 'OK', emb_print_status: 'WATCH', remarks: 'Chest embroidery lot arriving 09:00 tomorrow' },
  ];

  const samplePlan: SamplePlanItem[] = [
    { id: 'smp-1', buyer: 'H&M Studio', style_id: 'ST-1047', item: '5-Pkt Basic Pant', sample_type: 'PP', plan_date: TODAY_ISO, qty: 8, status: 'APPROVED', remarks: 'Approved for bulk cutting' },
    { id: 'smp-2', buyer: 'Zara Ltd', style_id: 'ST-1046', item: 'Cargo Trousers', sample_type: 'SIZE_SET', plan_date: TODAY_ISO, qty: 12, status: 'SEWING', remarks: 'S-XXL shrinkage verification' },
    { id: 'smp-3', buyer: 'Uniqlo Basic', style_id: 'ST-1049', item: 'Poplin Shirt', sample_type: 'FIT', plan_date: addDaysIso(TODAY_ISO, 1), qty: 6, status: 'SUBMITTED', remarks: 'Awaiting buyer fit comment' },
    { id: 'smp-4', buyer: 'Next Wear', style_id: 'ST-1048', item: 'Pique Polo', sample_type: 'DEVELOPMENT', plan_date: addDaysIso(TODAY_ISO, 1), qty: 9, status: 'PLANNED', remarks: '220 GSM fabric trial' },
    { id: 'smp-5', buyer: 'Northstar Apparel', style_id: 'ST-1052', item: 'Twill Overshirt', sample_type: 'DEVELOPMENT', plan_date: addDaysIso(TODAY_ISO, 2), qty: 10, status: 'PLANNED', remarks: 'New SS27 proto sample' },
  ];

  const poColorSizes: PoColorSize[] = [
    // ord-1: 10,000 pcs (Navy 4000 / White 3500 / Sky 2500)
    { id: 'cs-1', order_style_id: 'ord-1', color: 'Navy', size: 'S', qty: 800 },
    { id: 'cs-2', order_style_id: 'ord-1', color: 'Navy', size: 'M', qty: 1400 },
    { id: 'cs-3', order_style_id: 'ord-1', color: 'Navy', size: 'L', qty: 1200 },
    { id: 'cs-4', order_style_id: 'ord-1', color: 'Navy', size: 'XL', qty: 600 },
    { id: 'cs-5', order_style_id: 'ord-1', color: 'White', size: 'S', qty: 700 },
    { id: 'cs-6', order_style_id: 'ord-1', color: 'White', size: 'M', qty: 1200 },
    { id: 'cs-7', order_style_id: 'ord-1', color: 'White', size: 'L', qty: 1050 },
    { id: 'cs-8', order_style_id: 'ord-1', color: 'White', size: 'XL', qty: 550 },
    { id: 'cs-9', order_style_id: 'ord-1', color: 'Sky', size: 'M', qty: 1000 },
    { id: 'cs-10', order_style_id: 'ord-1', color: 'Sky', size: 'L', qty: 950 },
    { id: 'cs-11', order_style_id: 'ord-1', color: 'Sky', size: 'XL', qty: 550 },
    // ord-2: 12,500 pcs (Olive 7000 / Khaki 5500)
    { id: 'cs-12', order_style_id: 'ord-2', color: 'Olive', size: 'M', qty: 2400 },
    { id: 'cs-13', order_style_id: 'ord-2', color: 'Olive', size: 'L', qty: 2800 },
    { id: 'cs-14', order_style_id: 'ord-2', color: 'Olive', size: 'XL', qty: 1800 },
    { id: 'cs-15', order_style_id: 'ord-2', color: 'Khaki', size: 'M', qty: 2000 },
    { id: 'cs-16', order_style_id: 'ord-2', color: 'Khaki', size: 'L', qty: 2100 },
    { id: 'cs-17', order_style_id: 'ord-2', color: 'Khaki', size: 'XL', qty: 1400 },
    // ord-3: 14,000 pcs (Indigo 8000 / Black 6000)
    { id: 'cs-18', order_style_id: 'ord-3', color: 'Indigo', size: 'M', qty: 3000 },
    { id: 'cs-19', order_style_id: 'ord-3', color: 'Indigo', size: 'L', qty: 3200 },
    { id: 'cs-20', order_style_id: 'ord-3', color: 'Indigo', size: 'XL', qty: 1800 },
    { id: 'cs-21', order_style_id: 'ord-3', color: 'Black', size: 'M', qty: 2200 },
    { id: 'cs-22', order_style_id: 'ord-3', color: 'Black', size: 'L', qty: 2400 },
    { id: 'cs-23', order_style_id: 'ord-3', color: 'Black', size: 'XL', qty: 1400 },
  ];

  // SEWING output is auto-pulled from hourly_production; manual stages cover Cutting, Input, Finishing, Packing, Shipment
  const wipLogs: WipStageLog[] = [
    { id: 'wip-1', order_style_id: 'ord-1', stage: 'CUTTING', color: 'Navy', date: addDaysIso(TODAY_ISO, -4), qty: 2800, remarks: 'Marker batch #1' },
    { id: 'wip-2', order_style_id: 'ord-1', stage: 'CUTTING', color: 'White', date: addDaysIso(TODAY_ISO, -2), qty: 1900, remarks: 'Marker batch #2' },
    { id: 'wip-3', order_style_id: 'ord-1', stage: 'INPUT', color: 'Navy', date: addDaysIso(TODAY_ISO, -3), qty: 2400, remarks: 'Line A initial load' },
    { id: 'wip-4', order_style_id: 'ord-1', stage: 'INPUT', color: 'White', date: addDaysIso(TODAY_ISO, -1), qty: 1100, remarks: 'Top-up bundles' },
    { id: 'wip-5', order_style_id: 'ord-1', stage: 'FINISHING', color: 'ALL', date: addDaysIso(TODAY_ISO, -1), qty: 1150, remarks: 'Steam press & trim' },
    { id: 'wip-6', order_style_id: 'ord-1', stage: 'PACKING', color: 'ALL', date: TODAY_ISO, qty: 860, remarks: 'Carton 1-43 packed' },
    { id: 'wip-7', order_style_id: 'ord-1', stage: 'SHIPMENT', color: 'ALL', date: TODAY_ISO, qty: 400, remarks: 'Partial air lot' },
    { id: 'wip-8', order_style_id: 'ord-2', stage: 'CUTTING', color: 'Olive', date: addDaysIso(TODAY_ISO, -1), qty: 2200, remarks: 'Cargo panel cut' },
    { id: 'wip-9', order_style_id: 'ord-2', stage: 'INPUT', color: 'Olive', date: TODAY_ISO, qty: 1300, remarks: 'Line B day-1 feeding' },
    { id: 'wip-10', order_style_id: 'ord-3', stage: 'CUTTING', color: 'Indigo', date: addDaysIso(TODAY_ISO, -3), qty: 4800, remarks: 'Denim lay 1-3' },
    { id: 'wip-11', order_style_id: 'ord-3', stage: 'INPUT', color: 'Indigo', date: addDaysIso(TODAY_ISO, -2), qty: 3200, remarks: 'Line C repeat feed' },
    { id: 'wip-12', order_style_id: 'ord-3', stage: 'FINISHING', color: 'ALL', date: addDaysIso(TODAY_ISO, -1), qty: 1400, remarks: 'Wash return lot 1' },
    { id: 'wip-13', order_style_id: 'ord-3', stage: 'PACKING', color: 'ALL', date: TODAY_ISO, qty: 950, remarks: 'Ready in FG store' },
  ];

  const machinePool: MachineAsset[] = [
    { id: 'mc-1', code: 'MC-SNLS', name: 'Single Needle Lockstitch (Auto Trimmer)', category: 'MACHINE', machine_type: 'SNLS', total_qty: 75, in_maintenance_qty: 3, allocated_manual_qty: 38, location: 'Floor 1 & 2', remarks: 'Juki DDL-9000C fleet' },
    { id: 'mc-2', code: 'MC-DNLS', name: 'Double Needle Lockstitch (Split Bar)', category: 'MACHINE', machine_type: 'DNLS', total_qty: 16, in_maintenance_qty: 1, allocated_manual_qty: 10, location: 'Floor 1', remarks: 'Placket & pocket topstitch' },
    { id: 'mc-3', code: 'MC-4TOL', name: '4-Thread Overlock', category: 'MACHINE', machine_type: '4T OL', total_qty: 28, in_maintenance_qty: 2, allocated_manual_qty: 16, location: 'Floor 1 & 2', remarks: 'Pegasus M900 series' },
    { id: 'mc-4', code: 'MC-5TOL', name: '5-Thread Safety Overlock', category: 'MACHINE', machine_type: '5T OL', total_qty: 22, in_maintenance_qty: 1, allocated_manual_qty: 14, location: 'Floor 1', remarks: 'Woven sleeve & outseam' },
    { id: 'mc-5', code: 'MC-FOFA', name: 'Feed-of-the-Arm (Chainstitch)', category: 'MACHINE', machine_type: 'FOFA', total_qty: 14, in_maintenance_qty: 2, allocated_manual_qty: 10, location: 'Floor 1', remarks: '2 units awaiting looper spare — tight capacity' },
    { id: 'mc-6', code: 'MC-BHBA', name: 'Buttonhole & Button Attach Set', category: 'MACHINE', machine_type: 'BH/BA', total_qty: 12, in_maintenance_qty: 0, allocated_manual_qty: 6, location: 'Finishing / Line End', remarks: 'Brother HE-800C' },
    { id: 'mc-7', code: 'MC-BART', name: 'Electronic Bartack', category: 'MACHINE', machine_type: 'Bartack', total_qty: 14, in_maintenance_qty: 1, allocated_manual_qty: 11, location: 'Floor 1 & 2', remarks: 'Cargo & 5-pkt reinforcement' },
    { id: 'mc-8', code: 'MC-FLAT', name: 'Flatlock (Cylinder Bed)', category: 'MACHINE', machine_type: 'Flatlock', total_qty: 18, in_maintenance_qty: 1, allocated_manual_qty: 8, location: 'Floor 2 (Knit)', remarks: 'Ready for ST-1048 Pique Polo' },
    { id: 'fd-1', code: 'FD-WELT', name: 'Cargo Pocket Welt Folder (18mm)', category: 'FOLDER', machine_type: 'SNLS', total_qty: 4, in_maintenance_qty: 1, allocated_manual_qty: 4, location: 'IE Folder Crib', remarks: 'Shortage for Line B Cargo changeover — fabricate 2 spare' },
    { id: 'fd-2', code: 'FD-PLKT', name: 'Front Placket Folder (32mm)', category: 'FOLDER', machine_type: 'DNLS', total_qty: 8, in_maintenance_qty: 0, allocated_manual_qty: 4, location: 'IE Folder Crib', remarks: 'Standard woven shirt' },
    { id: 'fd-3', code: 'FD-BLOOP', name: 'Belt Loop Folder (12mm)', category: 'FOLDER', machine_type: 'Kansai', total_qty: 6, in_maintenance_qty: 0, allocated_manual_qty: 4, location: 'IE Folder Crib', remarks: '5-Pkt & Cargo' },
    { id: 'fd-4', code: 'FD-HEM', name: 'Bottom Hem Scroll Guide (10mm)', category: 'FOLDER', machine_type: 'SNLS', total_qty: 10, in_maintenance_qty: 0, allocated_manual_qty: 5, location: 'IE Folder Crib', remarks: 'Shirt bottom hem' },
  ];

  const auditLogs = [
    { id: 'aud-1', table_name: 'ie_style_standards', record_id: 'std-1', action: 'APPROVE', old_value: { status: 'DRAFT', smv: 18.0 }, new_value: { status: 'APPROVED', smv: 18.0, peak_eff: 55 }, changed_by: 'Tanvir Ahmed', occurred_at: `${TODAY_ISO} 08:15:00` },
    { id: 'aud-2', table_name: 'line_loading_plans', record_id: 'plan-2', action: 'INSERT', old_value: null, new_value: { line: 'B', style: 'ST-1046', feeding_min: 528, changeover: 'EASY_TO_CRITICAL' }, changed_by: 'Nusrat Jahan', occurred_at: `${TODAY_ISO} 08:42:18` },
    { id: 'aud-3', table_name: 'hourly_production', record_id: 'prod-0-3', action: 'UPSERT_OFFLINE', old_value: null, new_value: { line: 'A', slot: '11:00-12:00', good_qty: 74, npt_min: 120 }, changed_by: 'sup.a@factory.com', occurred_at: `${TODAY_ISO} 12:03:45` },
    { id: 'aud-4', table_name: 'qc_inspections', record_id: 'qc-1', action: 'UPSERT_OFFLINE', old_value: null, new_value: { line: 'A', checked: 400, pass: 372, alter: 20, reject: 8 }, changed_by: 'qc.a@factory.com', occurred_at: `${TODAY_ISO} 10:08:12` },
  ];

  const userLines: UserLineAssignment[] = [
    { id: 'ul-1', user_id: 'usr-sup', line_id: 'line-a' },
    { id: 'ul-2', user_id: 'usr-qc', line_id: 'line-a' },
    { id: 'ul-3', user_id: 'usr-qc', line_id: 'line-b' },
  ];

  return {
    floors: [
      { id: 'floor-1f', name: 'Floor 1 (Woven)' },
      { id: 'floor-2f', name: 'Floor 2 (Woven & Knit)' },
    ],
    lines,
    shifts,
    holidays,
    orders,
    standards,
    operations,
    plans,
    production,
    qc,
    taMilestones,
    riskAnalysis,
    samplePlan,
    poColorSizes,
    wipLogs,
    machinePool,
    profiles: [...SEEDED_PROFILES],
    userLines,
    auditLogs,
  };
}
