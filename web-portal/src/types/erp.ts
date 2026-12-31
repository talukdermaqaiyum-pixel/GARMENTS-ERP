export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'planner'
  | 'ie'
  | 'supervisor'
  | 'qc'
  | 'viewer';

export const isSuperAdminRole = (role: UserRole): boolean => role === 'super_admin';
export const isAdminRole = (role: UserRole): boolean =>
  role === 'super_admin' || role === 'admin';

export type WebRoute =
  | 'dashboard'
  | 'orders'
  | 'capacity'
  | 'loading'
  | 'ie'
  | 'sops'
  | 'floor'
  | 'andon'
  | 'catchup'
  | 'wip'
  | 'machines'
  | 'quality'
  | 'reports'
  | 'master'
  | 'audit';

export type StyleComplexity = 'BASIC' | 'SEMI_CRITICAL' | 'CRITICAL';
export type ChangeoverType = 'STANDARD' | 'EASY_TO_CRITICAL';
export type GateStatus = 'OK' | 'WATCH' | 'RISK' | 'PENDING';
export type ManualWipStage = 'CUTTING' | 'INPUT' | 'FINISHING' | 'PACKING' | 'SHIPMENT';
export type MachineAssetCategory = 'MACHINE' | 'FOLDER';

export interface MachineAsset {
  id: string;
  code: string;
  name: string;
  category: MachineAssetCategory;
  machine_type: string;
  total_qty: number;
  in_maintenance_qty: number;
  allocated_manual_qty: number;
  location: string;
  remarks: string;
}

export interface PoColorSize {
  id: string;
  order_style_id: string;
  color: string;
  size: string;
  qty: number;
}

export interface WipStageLog {
  id: string;
  order_style_id: string;
  stage: ManualWipStage;
  color: string;
  date: string;
  qty: number;
  remarks: string;
}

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

export interface UserLineAssignment {
  id: string;
  user_id: string;
  line_id: string;
}

export interface OrderStyle {
  id: string;
  buyer: string;
  style_id: string;
  po_no: string;
  item_category: string;
  commodity: 'WOVEN' | 'KNIT';
  complexity: StyleComplexity;
  colors: string;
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

export type EfficiencyBasis = 'HELPER_INCLUSIVE' | 'OPERATOR_ONLY';

export interface ObOperation {
  id: string;
  standard_id: string;
  seq: number;
  name: string;
  machine: string;
  smv: number;
  workers: number;
  helpers?: number;
  ironmen?: number;
  remarks?: string;
  is_critical?: boolean;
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
  is_repeat_style?: boolean;
  changeover_type?: ChangeoverType;
  feeding_time_min?: number;
  prev_balance_shifted?: boolean;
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
  actual_hours?: number | null;
  version: number;
  sync_status?: 'SYNCED' | 'PENDING';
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

export interface TaMilestone {
  id: string;
  order_style_id: string;
  seq: number;
  activity: string;
  dependencies: string;
  offset_days: number;
  calendar_date: string;
  revised_date: string | null;
  status: 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'DELAYED';
  remarks: string;
  responsible: string;
}

export interface RiskAnalysisItem {
  id: string;
  line_id: string;
  slot_type: 'RUNNING' | 'NEXT_1' | 'NEXT_2';
  order_style_id: string | null;
  bpcd: string;
  pcd: string;
  sew_start: string;
  sew_complete: string;
  ship_date: string;
  pattern_status: GateStatus;
  sample_status: GateStatus;
  fabrics_status: GateStatus;
  accessories_status: GateStatus;
  machines_folders_status: GateStatus;
  special_ops_status: GateStatus;
  emb_print_status: GateStatus;
  remarks: string;
}

export interface SamplePlanItem {
  id: string;
  buyer: string;
  style_id: string;
  item: string;
  sample_type: 'DEVELOPMENT' | 'FIT' | 'PP' | 'SIZE_SET';
  plan_date: string;
  qty: number;
  status: 'PLANNED' | 'SEWING' | 'SUBMITTED' | 'APPROVED';
  remarks: string;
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
  taMilestones: TaMilestone[];
  riskAnalysis: RiskAnalysisItem[];
  samplePlan: SamplePlanItem[];
  poColorSizes: PoColorSize[];
  wipLogs: WipStageLog[];
  machinePool: MachineAsset[];
  profiles: Profile[];
  userLines: UserLineAssignment[];
  auditLogs: AuditLog[];
}
