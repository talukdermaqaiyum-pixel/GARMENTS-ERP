import { addDaysIso, calculateRampUp } from '../lib/ieFormulas';
import type { ErpDataset, Profile, QcInspection } from '../types/erp';

export const TODAY_ISO = new Date().toISOString().slice(0, 10);

export const SEEDED_PROFILES: Profile[] = [
  { user_id: 'usr-admin', email: 'admin@factory.com', full_name: 'Rahim Uddin', role: 'admin', active: true },
  { user_id: 'usr-planner', email: 'planner@factory.com', full_name: 'Nusrat Jahan', role: 'planner', active: true },
  { user_id: 'usr-ie', email: 'ie@factory.com', full_name: 'Tanvir Ahmed', role: 'ie', active: true },
  { user_id: 'usr-viewer', email: 'viewer@factory.com', full_name: 'Board Viewer', role: 'viewer', active: true },
  { user_id: 'usr-pending', email: 'new.user@factory.com', full_name: 'Sadia Islam', role: 'viewer', active: false },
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
    { id: 'ord-1', buyer: 'Northstar Apparel', style_id: 'ST-1045', po_no: 'PO-7788', item_category: 'Woven Shirt', commodity: 'WOVEN' as const, qty: 10000, ex_factory: addDaysIso(TODAY_ISO, 14), gsm: 0, dia: 0, loss_pct: 0, body_area_m2: 0.85, status: 'Running' as const },
    { id: 'ord-2', buyer: 'Zara Ltd', style_id: 'ST-1046', po_no: 'PO-7789', item_category: 'Chino Trousers', commodity: 'WOVEN' as const, qty: 12500, ex_factory: addDaysIso(TODAY_ISO, 18), gsm: 0, dia: 0, loss_pct: 0, body_area_m2: 0.85, status: 'Planned' as const },
    { id: 'ord-3', buyer: 'H&M Studio', style_id: 'ST-1047', po_no: 'PO-7790', item_category: 'Oxford Shirt', commodity: 'WOVEN' as const, qty: 14000, ex_factory: addDaysIso(TODAY_ISO, 12), gsm: 0, dia: 0, loss_pct: 0, body_area_m2: 0.85, status: 'In Planning' as const },
    { id: 'ord-4', buyer: 'Next Wear', style_id: 'ST-1048', po_no: 'PO-7791', item_category: 'Pique Polo', commodity: 'KNIT' as const, qty: 8500, ex_factory: addDaysIso(TODAY_ISO, 25), gsm: 220, dia: 36, loss_pct: 6, body_area_m2: 0.88, status: 'Planned' as const },
    { id: 'ord-5', buyer: 'Uniqlo Basic', style_id: 'ST-1049', po_no: 'PO-7792', item_category: 'Poplin Shirt', commodity: 'WOVEN' as const, qty: 9000, ex_factory: addDaysIso(TODAY_ISO, 30), gsm: 0, dia: 0, loss_pct: 0, body_area_m2: 0.85, status: 'Open' as const },
  ];

  const standards = [
    { id: 'std-1', order_style_id: 'ord-1', version: 1, smv: 18.0, target_eff: 70, learning_curve: [40, 60, 80, 100], cot_min: 120, status: 'APPROVED' as const, approved_by: 'Tanvir Ahmed', approved_at: `${TODAY_ISO} 08:15:00` },
    { id: 'std-2', order_style_id: 'ord-2', version: 1, smv: 22.0, target_eff: 70, learning_curve: [40, 60, 80, 100], cot_min: 150, status: 'APPROVED' as const, approved_by: 'Tanvir Ahmed', approved_at: `${TODAY_ISO} 08:20:00` },
    { id: 'std-3', order_style_id: 'ord-3', version: 1, smv: 16.5, target_eff: 72, learning_curve: [45, 65, 85, 100], cot_min: 120, status: 'APPROVED' as const, approved_by: 'Tanvir Ahmed', approved_at: `${TODAY_ISO} 08:25:00` },
    { id: 'std-4', order_style_id: 'ord-4', version: 1, smv: 12.0, target_eff: 75, learning_curve: [50, 70, 85, 100], cot_min: 90, status: 'APPROVED' as const, approved_by: 'Tanvir Ahmed', approved_at: `${TODAY_ISO} 08:30:00` },
    { id: 'std-5', order_style_id: 'ord-5', version: 1, smv: 17.5, target_eff: 70, learning_curve: [40, 60, 80, 100], cot_min: 120, status: 'DRAFT' as const, approved_by: null, approved_at: null },
  ];

  // Exact sum = 18.00 min across 35 direct manpower (30 op + 5 helper)
  const operations = [
    { id: 'ob-1', standard_id: 'std-1', seq: 1, name: 'Collar Join & Topstitch', machine: 'SNLS', smv: 2.15, workers: 4 },
    { id: 'ob-2', standard_id: 'std-1', seq: 2, name: 'Cuff Making & Hem', machine: 'SNLS', smv: 1.85, workers: 4 },
    { id: 'ob-3', standard_id: 'std-1', seq: 3, name: 'Front Placket Attach', machine: 'DNLS', smv: 1.95, workers: 3 },
    { id: 'ob-4', standard_id: 'std-1', seq: 4, name: 'Pocket Set & Bartack', machine: 'SNLS', smv: 1.60, workers: 3 },
    { id: 'ob-5', standard_id: 'std-1', seq: 5, name: 'Shoulder Join & Topstitch', machine: '4T OL', smv: 1.45, workers: 3 },
    { id: 'ob-6', standard_id: 'std-1', seq: 6, name: 'Sleeve Attach', machine: '5T OL', smv: 2.20, workers: 4 },
    { id: 'ob-7', standard_id: 'std-1', seq: 7, name: 'Side Seam Close', machine: 'FOFA', smv: 2.10, workers: 4 },
    { id: 'ob-8', standard_id: 'std-1', seq: 8, name: 'Bottom Hem', machine: 'SNLS', smv: 1.35, workers: 3 },
    { id: 'ob-9', standard_id: 'std-1', seq: 9, name: 'Buttonhole & Attach', machine: 'BH/BA', smv: 1.85, workers: 3 },
    { id: 'ob-10', standard_id: 'std-1', seq: 10, name: 'Thread Trim & Check (Helper)', machine: 'Manual', smv: 1.50, workers: 4 },
  ];

  const r1 = calculateRampUp({ orderQty: 10000, manpower: 35, workingHours: 10, targetEffPct: 70, smvMin: 18, learningCurve: [40, 60, 80, 100], startDate: addDaysIso(TODAY_ISO, -3), holidays: holidaySet });
  const r2 = calculateRampUp({ orderQty: 12500, manpower: 40, workingHours: 10, targetEffPct: 70, smvMin: 22, learningCurve: [40, 60, 80, 100], startDate: TODAY_ISO, holidays: holidaySet });
  const r3 = calculateRampUp({ orderQty: 14000, manpower: 42, workingHours: 10, targetEffPct: 72, smvMin: 16.5, learningCurve: [45, 65, 85, 100], startDate: addDaysIso(TODAY_ISO, -2), holidays: holidaySet });
  const r4 = calculateRampUp({ orderQty: 8500, manpower: 38, workingHours: 8, targetEffPct: 75, smvMin: 12, learningCurve: [50, 70, 85, 100], startDate: addDaysIso(TODAY_ISO, 2), holidays: holidaySet });

  const plans = [
    { id: 'plan-1', line_id: 'line-a', order_style_id: 'ord-1', standard_id: 'std-1', shift_id: 'shift-ot', start_date: addDaysIso(TODAY_ISO, -3), qty: 10000, projected_end: r1.projectedEndDate, utilization_pct: 87.5 },
    { id: 'plan-2', line_id: 'line-b', order_style_id: 'ord-2', standard_id: 'std-2', shift_id: 'shift-ot', start_date: TODAY_ISO, qty: 12500, projected_end: r2.projectedEndDate, utilization_pct: 102.04 },
    { id: 'plan-3', line_id: 'line-c', order_style_id: 'ord-3', standard_id: 'std-3', shift_id: 'shift-ot', start_date: addDaysIso(TODAY_ISO, -2), qty: 14000, projected_end: r3.projectedEndDate, utilization_pct: 91.4 },
    { id: 'plan-4', line_id: 'line-d', order_style_id: 'ord-4', standard_id: 'std-4', shift_id: 'shift-day', start_date: addDaysIso(TODAY_ISO, 2), qty: 8500, projected_end: r4.projectedEndDate, utilization_pct: 78.2 },
  ];

  const slots = ['08:00-09:00', '09:00-10:00', '10:00-11:00', '11:00-12:00', '13:00-14:00', '14:00-15:00'];
  const reasons = ['Machine Breakdown', 'Bundle Waiting', 'Thread Breakage', 'Quality Rework'];
  const seedMatrix = [
    { line: lines[0], ord: 'ord-1', qtys: [78, 82, 80, 74, 84, 79], npts: [0, 0, 35, 120, 0, 40] },
    { line: lines[1], ord: 'ord-2', qtys: [66, 70, 68, 72, 65, 69], npts: [60, 0, 50, 0, 80, 20] },
    { line: lines[2], ord: 'ord-3', qtys: [102, 108, 104, 110, 106, 98], npts: [0, 0, 25, 0, 0, 70] },
    { line: lines[3], ord: 'ord-4', qtys: [115, 122, 118, 124, 120, 116], npts: [30, 0, 0, 0, 20, 0] },
  ];

  const production = seedMatrix.flatMap((m, li) =>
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
    })),
  );

  const qc: QcInspection[] = [
    { id: 'qc-1', client_sync_id: 'qc-sync-1', line_id: 'line-a', order_style_id: 'ord-1', date: TODAY_ISO, hour_slot: '09:00-10:00', checked: 400, pass_qty: 372, alter_qty: 20, reject_qty: 8, defects: { 'Broken Stitch': 14, 'Skip Stitch': 9, 'Open Seam': 7, 'Oil Stain': 4, Puckering: 2 }, version: 1 },
    { id: 'qc-2', client_sync_id: 'qc-sync-2', line_id: 'line-b', order_style_id: 'ord-2', date: TODAY_ISO, hour_slot: '10:00-11:00', checked: 250, pass_qty: 236, alter_qty: 11, reject_qty: 3, defects: { 'Open Seam': 7, 'Broken Stitch': 6, 'Uneven Hem': 3, Puckering: 2 }, version: 1 },
    { id: 'qc-3', client_sync_id: 'qc-sync-3', line_id: 'line-c', order_style_id: 'ord-3', date: TODAY_ISO, hour_slot: '11:00-12:00', checked: 320, pass_qty: 306, alter_qty: 10, reject_qty: 4, defects: { 'Skip Stitch': 6, 'Broken Stitch': 5, 'Oil Stain': 4 }, version: 1 },
  ];

  const auditLogs = [
    { id: 'aud-1', table_name: 'ie_style_standards', record_id: 'std-1', action: 'APPROVE', old_value: { status: 'DRAFT', smv: 18.0 }, new_value: { status: 'APPROVED', smv: 18.0 }, changed_by: 'Tanvir Ahmed', occurred_at: `${TODAY_ISO} 08:15:00` },
    { id: 'aud-2', table_name: 'line_loading_plans', record_id: 'plan-2', action: 'INSERT', old_value: null, new_value: { line: 'B', style: 'ST-1046', utilization_pct: 102.04 }, changed_by: 'Nusrat Jahan', occurred_at: `${TODAY_ISO} 08:42:18` },
    { id: 'aud-3', table_name: 'hourly_production', record_id: 'prod-0-3', action: 'UPSERT_OFFLINE', old_value: null, new_value: { line: 'A', slot: '11:00-12:00', good_qty: 74, npt_min: 120 }, changed_by: 'sup.a@factory.com', occurred_at: `${TODAY_ISO} 12:03:45` },
    { id: 'aud-4', table_name: 'qc_inspections', record_id: 'qc-1', action: 'UPSERT_OFFLINE', old_value: null, new_value: { line: 'A', checked: 400, pass: 372, alter: 20, reject: 8 }, changed_by: 'qc.a@factory.com', occurred_at: `${TODAY_ISO} 10:08:12` },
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
    auditLogs,
  };
}
