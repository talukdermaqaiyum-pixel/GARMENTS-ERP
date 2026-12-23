export type UserRole = 'admin' | 'planner' | 'ie' | 'supervisor' | 'qc' | 'viewer';

export type WebRoute =
  | 'dashboard'
  | 'loading'
  | 'ie'
  | 'reports'
  | 'audit';

export interface Floor {
  id: string;
  name: string;
}

export interface SewingLine {
  id: string;
  code: string;
  floor_id: string;
  machines: number;
  std_operators: number;
  std_helpers: number;
  active: boolean;
}

export interface Shift {
  id: string;
  name: string;
  start_time: string;
  end_time: string;
  break_min: number;
  net_hours: number;
  crosses_midnight: boolean;
  active: boolean;
}

export interface Holiday {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
}

export interface Profile {
  user_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  active: boolean;
}

export interface OrderStyle {
  id: string;
  buyer: string;
  style_id: string;
  po_no: string;
  item_category: string;
  commodity: 'WOVEN' | 'KNIT';
  qty: number;
  ex_factory: string;
  gsm: number;
  dia: number;
  loss_pct: number;
  body_area_m2: number;
  status: 'Open' | 'In Planning' | 'Planned' | 'Running' | 'Completed';
}

export interface IeStyleStandard {
  id: string;
  order_style_id: string;
  version: number;
  smv: number;
  target_eff: number;
  learning_curve: number[];
  cot_min: number;
  status: 'DRAFT' | 'APPROVED';
  approved_by: string | null;
  approved_at: string | null;
}

export interface ObOperation {
  id: string;
  standard_id: string;
  seq: number;
  name: string;
  machine: string;
  smv: number;
  workers: number;
}

export interface LineLoadingPlan {
  id: string;
  line_id: string;
  order_style_id: string;
  standard_id: string;
  shift_id: string;
  start_date: string;
  qty: number;
  projected_end: string;
  utilization_pct: number;
}

export interface HourlyProduction {
  id: string;
  client_sync_id: string;
  line_id: string;
  order_style_id: string;
  date: string;
  hour_slot: string;
  good_qty: number;
  operators: number;
  helpers: number;
  npt_min: number;
  npt_reason_name: string | null;
  remarks: string;
  version: number;
}

export interface QcInspection {
  id: string;
  client_sync_id: string;
  line_id: string;
  order_style_id: string;
  date: string;
  hour_slot: string;
  checked: number;
  pass_qty: number;
  alter_qty: number;
  reject_qty: number;
  defects: Record<string, number>;
  version: number;
}

export interface AuditLog {
  id: string;
  table_name: string;
  record_id: string;
  action: string;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  changed_by: string;
  occurred_at: string;
}

export interface ErpDataset {
  floors: Floor[];
  lines: SewingLine[];
  shifts: Shift[];
  holidays: Holiday[];
  orders: OrderStyle[];
  standards: IeStyleStandard[];
  operations: ObOperation[];
  plans: LineLoadingPlan[];
  production: HourlyProduction[];
  qc: QcInspection[];
  auditLogs: AuditLog[];
}
