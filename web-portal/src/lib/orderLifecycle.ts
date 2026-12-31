import type {
  HourlyProduction,
  LineLoadingPlan,
  ManualWipStage,
  OrderStyle,
  RiskAnalysisItem,
  SewingLine,
  TaMilestone,
  WipStageLog,
} from '../types/erp';

export const ORDER_STATUS_OPTIONS: OrderStyle['status'][] = [
  'Open',
  'In Planning',
  'Planned',
  'Running',
  'Completed',
];

export interface OrderAllocationSummary {
  assignedLines: SewingLine[];
  assignedLineLabel: string;
  allocatedQty: number;
  remainingQty: number;
  producedQty: number;
  progressPct: number;
  isSplit: boolean;
  isOverAllocated: boolean;
}

export function canOrderBeRunning(plansCount: number, totalGoodQty: number): boolean {
  return plansCount > 0 && totalGoodQty > 0;
}

export function canOrderBeCompleted(orderQty: number, totalShippedQty: number): boolean {
  return orderQty > 0 && totalShippedQty >= orderQty;
}

export function isSewingDonePendingShipment(
  orderQty: number,
  totalGoodQty: number,
  totalShippedQty: number,
): boolean {
  return orderQty > 0 && totalGoodQty >= orderQty && totalShippedQty < orderQty;
}

export function sumOrderShippedQty(orderId: string, wipLogs: Pick<WipStageLog, 'order_style_id' | 'stage' | 'qty'>[]): number {
  return wipLogs
    .filter((w) => w.order_style_id === orderId && w.stage === 'SHIPMENT')
    .reduce((sum, w) => sum + w.qty, 0);
}

export function sumOrderWipStageQty(
  orderId: string,
  stage: ManualWipStage,
  wipLogs: Pick<WipStageLog, 'order_style_id' | 'stage' | 'qty'>[],
): number {
  return wipLogs
    .filter((w) => w.order_style_id === orderId && w.stage === stage)
    .reduce((sum, w) => sum + w.qty, 0);
}

export interface ProductionLineInputValidation {
  valid: boolean;
  error: string | null;
  inputTotal: number;
  otherSewingTotal: number;
  availableLineWip: number;
  projectedSewingTotal: number;
}

/**
 * Enforces Line Input -> Sewing Output hard gate:
 * - Cannot log sewing good_qty > 0 when order Line Input = 0.
 * - Cumulative sewing output cannot exceed cumulative Line Input.
 * - Updating an existing sewing row cannot drop order sewing below logged Finishing.
 */
export function validateProductionLineInput(params: {
  goodQty: number;
  inputTotal: number;
  otherSewingTotal: number;
  finishingTotal?: number;
  isUpdate?: boolean;
}): ProductionLineInputValidation {
  const {
    goodQty,
    inputTotal,
    otherSewingTotal,
    finishingTotal = 0,
    isUpdate = false,
  } = params;

  const cleanQty = Math.max(0, Math.round(goodQty));
  const cleanInput = Math.max(0, Math.round(inputTotal));
  const cleanOtherSew = Math.max(0, Math.round(otherSewingTotal));
  const cleanFinish = Math.max(0, Math.round(finishingTotal));
  const availableLineWip = Math.max(0, cleanInput - cleanOtherSew);
  const projectedSewingTotal = cleanOtherSew + cleanQty;

  let error: string | null = null;
  if (cleanQty > 0 && cleanInput <= 0) {
    error =
      'Sewing output blocked: no Line Input has been logged for this style yet. Log Cutting → Line Input in WIP Pipeline first.';
  } else if (cleanQty > 0 && projectedSewingTotal > cleanInput) {
    error = `Sewing output blocked: cumulative sewing (${projectedSewingTotal.toLocaleString()} pcs) exceeds Line Input (${cleanInput.toLocaleString()} pcs). Available Line WIP: ${availableLineWip.toLocaleString()} pcs.`;
  } else if (isUpdate && cleanFinish > 0 && projectedSewingTotal < cleanFinish) {
    error = `Sewing update blocked: total sewing output (${projectedSewingTotal.toLocaleString()} pcs) cannot fall below logged Finishing (${cleanFinish.toLocaleString()} pcs).`;
  }

  return {
    valid: error === null,
    error,
    inputTotal: cleanInput,
    otherSewingTotal: cleanOtherSew,
    availableLineWip,
    projectedSewingTotal,
  };
}

/**
 * Pure end-to-end lifecycle transition rule:
 * - Completed ONLY when totalShippedQty >= orderQty (actual shipment meets PO qty)
 * - Running when allocated to >= 1 line AND totalGoodQty > 0
 * - Planned when allocated to >= 1 line, no output yet
 * - In Planning when OB operations exist or SMV is approved
 * - Open otherwise
 */
export function deriveOrderStatus(params: {
  orderQty: number;
  totalGoodQty: number;
  totalShippedQty?: number;
  plans: Pick<LineLoadingPlan, 'start_date'>[];
  hasOperations: boolean;
  hasApprovedStandard: boolean;
  todayIso?: string;
}): OrderStyle['status'] {
  const {
    orderQty,
    totalGoodQty,
    totalShippedQty = 0,
    plans,
    hasOperations,
    hasApprovedStandard,
  } = params;

  if (canOrderBeCompleted(orderQty, totalShippedQty)) {
    return 'Completed';
  }
  if (canOrderBeRunning(plans.length, totalGoodQty)) {
    return 'Running';
  }
  if (plans.length > 0) {
    return 'Planned';
  }
  if (hasOperations || hasApprovedStandard) {
    return 'In Planning';
  }
  return 'Open';
}

export interface WipStageValidationResult {
  valid: boolean;
  error: string | null;
  upstreamStageLabel: string | null;
  upstreamTotal: number;
  currentStageTotalExclSelf: number;
  maxAllowedQty: number | null;
  minAllowedQty: number;
}

/**
 * Strictly enforces the 6-stage garments material-flow chain per order:
 *   CUTTING >= INPUT >= SEWING (auto) >= FINISHING >= PACKING >= SHIPMENT
 * Deadlock-free: allows adding Cutting / Input batches to recover legacy orders
 * where Input < Sewing, while blocking any edit that reduces Input below Sewing.
 */
export function validateWipStageSave(params: {
  stage: ManualWipStage;
  qty: number;
  cutExclSelf: number;
  inputExclSelf: number;
  prevInputTotal?: number;
  sewingTotal: number;
  qcRejectQty?: number;
  prevFinishingTotal?: number;
  finishingExclSelf: number;
  packingExclSelf: number;
  shipmentExclSelf: number;
}): WipStageValidationResult {
  const {
    stage,
    qty,
    cutExclSelf,
    inputExclSelf,
    prevInputTotal,
    sewingTotal,
    qcRejectQty = 0,
    prevFinishingTotal,
    finishingExclSelf,
    packingExclSelf,
    shipmentExclSelf,
  } = params;

  const cleanQty = Math.round(qty);
  if (!Number.isFinite(cleanQty) || cleanQty < 0) {
    return {
      valid: false,
      error: 'Stage quantity cannot be negative.',
      upstreamStageLabel: null,
      upstreamTotal: 0,
      currentStageTotalExclSelf: 0,
      maxAllowedQty: null,
      minAllowedQty: 0,
    };
  }

  const baselineInput = prevInputTotal ?? inputExclSelf;
  const totals = {
    CUTTING: cutExclSelf + (stage === 'CUTTING' ? cleanQty : 0),
    INPUT: inputExclSelf + (stage === 'INPUT' ? cleanQty : 0),
    SEWING: sewingTotal,
    FINISHING: finishingExclSelf + (stage === 'FINISHING' ? cleanQty : 0),
    PACKING: packingExclSelf + (stage === 'PACKING' ? cleanQty : 0),
    SHIPMENT: shipmentExclSelf + (stage === 'SHIPMENT' ? cleanQty : 0),
  };

  let upstreamStageLabel: string | null = null;
  let upstreamTotal = 0;
  let currentStageTotalExclSelf = 0;
  let maxAllowedQty: number | null = null;
  let minAllowedQty = 0;

  const netSewingAvailable = Math.max(0, sewingTotal - Math.max(0, qcRejectQty));
  const baselineFinishing = prevFinishingTotal ?? finishingExclSelf;

  if (stage === 'CUTTING') {
    currentStageTotalExclSelf = cutExclSelf;
    minAllowedQty = Math.max(0, inputExclSelf - cutExclSelf);
  } else if (stage === 'INPUT') {
    upstreamStageLabel = 'Cutting';
    upstreamTotal = cutExclSelf;
    currentStageTotalExclSelf = inputExclSelf;
    maxAllowedQty = Math.max(0, cutExclSelf - inputExclSelf);
    minAllowedQty = Math.max(0, sewingTotal - inputExclSelf);
  } else if (stage === 'FINISHING') {
    upstreamStageLabel = qcRejectQty > 0 ? 'Net Sewing (Good − Reject)' : 'Sewing Output';
    upstreamTotal = netSewingAvailable;
    currentStageTotalExclSelf = finishingExclSelf;
    maxAllowedQty = Math.max(0, netSewingAvailable - finishingExclSelf);
    minAllowedQty = Math.max(0, packingExclSelf - finishingExclSelf);
  } else if (stage === 'PACKING') {
    upstreamStageLabel = 'Finishing';
    upstreamTotal = finishingExclSelf;
    currentStageTotalExclSelf = packingExclSelf;
    maxAllowedQty = Math.max(0, finishingExclSelf - packingExclSelf);
    minAllowedQty = Math.max(0, shipmentExclSelf - packingExclSelf);
  } else if (stage === 'SHIPMENT') {
    upstreamStageLabel = 'Packing';
    upstreamTotal = packingExclSelf;
    currentStageTotalExclSelf = shipmentExclSelf;
    maxAllowedQty = Math.max(0, packingExclSelf - shipmentExclSelf);
  }

  let error: string | null = null;
  if (totals.INPUT > totals.CUTTING) {
    error = `WIP sequence blocked: Line Input (${totals.INPUT.toLocaleString()} pcs) cannot exceed Cutting (${totals.CUTTING.toLocaleString()} pcs).`;
  } else if (totals.INPUT < totals.SEWING && totals.INPUT < baselineInput) {
    error = `WIP sequence blocked: Line Input (${totals.INPUT.toLocaleString()} pcs) cannot fall below Sewing Output (${totals.SEWING.toLocaleString()} pcs).`;
  } else if (totals.FINISHING > netSewingAvailable && totals.FINISHING > baselineFinishing) {
    error =
      qcRejectQty > 0
        ? `WIP sequence blocked: Finishing (${totals.FINISHING.toLocaleString()} pcs) cannot exceed Net Sewing (${netSewingAvailable.toLocaleString()} pcs = ${totals.SEWING.toLocaleString()} Good − ${Math.max(0, qcRejectQty).toLocaleString()} QC Reject).`
        : `WIP sequence blocked: Finishing (${totals.FINISHING.toLocaleString()} pcs) cannot exceed Sewing Output (${totals.SEWING.toLocaleString()} pcs).`;
  } else if (totals.PACKING > totals.FINISHING) {
    error = `WIP sequence blocked: Packing (${totals.PACKING.toLocaleString()} pcs) cannot exceed Finishing (${totals.FINISHING.toLocaleString()} pcs).`;
  } else if (totals.SHIPMENT > totals.PACKING) {
    error = `WIP sequence blocked: Shipment (${totals.SHIPMENT.toLocaleString()} pcs) cannot exceed Packing (${totals.PACKING.toLocaleString()} pcs).`;
  }

  return {
    valid: error === null,
    error,
    upstreamStageLabel,
    upstreamTotal,
    currentStageTotalExclSelf,
    maxAllowedQty,
    minAllowedQty,
  };
}

export function validateWipStageDelete(params: {
  cutAfterDelete: number;
  inputAfterDelete: number;
  sewingTotal: number;
  qcRejectQty?: number;
  finishingAfterDelete: number;
  packingAfterDelete: number;
  shipmentAfterDelete: number;
  deletedStage?: ManualWipStage;
}): string | null {
  if (params.inputAfterDelete > params.cutAfterDelete) {
    return `Cannot delete Cutting entry: remaining Cutting (${params.cutAfterDelete.toLocaleString()} pcs) would fall below Line Input (${params.inputAfterDelete.toLocaleString()} pcs).`;
  }
  if (
    (params.deletedStage === 'INPUT' || params.deletedStage === undefined) &&
    params.inputAfterDelete < params.sewingTotal
  ) {
    return `Cannot delete Line Input entry: remaining Line Input (${params.inputAfterDelete.toLocaleString()} pcs) would fall below Sewing Output (${params.sewingTotal.toLocaleString()} pcs).`;
  }
  if (params.packingAfterDelete > params.finishingAfterDelete) {
    return `Cannot delete Finishing entry: remaining Finishing (${params.finishingAfterDelete.toLocaleString()} pcs) would fall below Packing (${params.packingAfterDelete.toLocaleString()} pcs).`;
  }
  if (params.shipmentAfterDelete > params.packingAfterDelete) {
    return `Cannot delete Packing entry: remaining Packing (${params.packingAfterDelete.toLocaleString()} pcs) would fall below Shipment (${params.shipmentAfterDelete.toLocaleString()} pcs).`;
  }
  const rejectQty = Math.max(0, params.qcRejectQty ?? 0);
  const netSewingAvailable = Math.max(0, params.sewingTotal - rejectQty);
  if (params.finishingAfterDelete > netSewingAvailable) {
    return rejectQty > 0
      ? `WIP sequence violation: Finishing (${params.finishingAfterDelete.toLocaleString()} pcs) exceeds Net Sewing (${netSewingAvailable.toLocaleString()} pcs = ${params.sewingTotal.toLocaleString()} Good − ${rejectQty.toLocaleString()} QC Reject).`
      : `WIP sequence violation: Finishing (${params.finishingAfterDelete.toLocaleString()} pcs) exceeds Sewing Output (${params.sewingTotal.toLocaleString()} pcs).`;
  }
  return null;
}

export interface OrderPreProductionBlockers {
  isBlocked: boolean;
  riskGates: string[];
  delayedMilestones: string[];
}

const RISK_GATE_FIELDS: Array<{
  key: keyof Pick<
    RiskAnalysisItem,
    | 'pattern_status'
    | 'sample_status'
    | 'fabrics_status'
    | 'accessories_status'
    | 'machines_folders_status'
    | 'special_ops_status'
    | 'emb_print_status'
  >;
  label: string;
}> = [
  { key: 'pattern_status', label: 'Pattern' },
  { key: 'sample_status', label: 'Sample' },
  { key: 'fabrics_status', label: 'Fabrics' },
  { key: 'accessories_status', label: 'Accessories' },
  { key: 'machines_folders_status', label: 'Machines & Folders' },
  { key: 'special_ops_status', label: 'Special Ops' },
  { key: 'emb_print_status', label: 'Emb / Print' },
];

/**
 * Checks whether an order has unresolved pre-production RED RISK gates
 * in Risk Analysis or DELAYED milestones in T&A Calendar.
 */
export function getOrderPreProductionBlockers(
  orderId: string,
  riskAnalysis: RiskAnalysisItem[],
  taMilestones: TaMilestone[],
): OrderPreProductionBlockers {
  const riskSet = new Set<string>();
  riskAnalysis
    .filter((r) => r.order_style_id === orderId)
    .forEach((r) => {
      RISK_GATE_FIELDS.forEach(({ key, label }) => {
        if (r[key] === 'RISK') riskSet.add(label);
      });
    });

  const delayedMilestones = taMilestones
    .filter((t) => t.order_style_id === orderId && t.status === 'DELAYED')
    .map((t) => t.activity);

  const riskGates = Array.from(riskSet);
  return {
    isBlocked: riskGates.length > 0 || delayedMilestones.length > 0,
    riskGates,
    delayedMilestones,
  };
}

/**
 * Summarizes multi-line loading, remaining unallocated qty, and logged output for an order.
 */
export function getOrderAllocationSummary(
  orderId: string,
  orderQty: number,
  plans: LineLoadingPlan[],
  lines: SewingLine[],
  production: HourlyProduction[],
): OrderAllocationSummary {
  const orderPlans = plans.filter((p) => p.order_style_id === orderId);
  const lineIdSet = new Set(orderPlans.map((p) => p.line_id));
  const assignedLines = lines.filter((l) => lineIdSet.has(l.id));
  const assignedLineLabel = assignedLines.length
    ? assignedLines.map((l) => `Line ${l.code}`).join(', ')
    : 'Unassigned';

  const allocatedQty = orderPlans.reduce((sum, p) => sum + p.qty, 0);
  const remainingQty = orderQty - allocatedQty;
  const producedQty = production
    .filter((p) => p.order_style_id === orderId)
    .reduce((sum, p) => sum + p.good_qty, 0);
  const progressPct = orderQty > 0 ? Math.min(100, (producedQty / orderQty) * 100) : 0;

  return {
    assignedLines,
    assignedLineLabel,
    allocatedQty,
    remainingQty,
    producedQty,
    progressPct,
    isSplit: assignedLines.length > 1,
    isOverAllocated: allocatedQty > orderQty,
  };
}

/**
 * Detects PostgREST missing-column errors so Supabase writes gracefully fall back
 * if Migration 002 columns haven't been applied to the remote project yet.
 */
export function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === '42703' || error.code === 'PGRST204') return true;
  const msg = (error.message ?? '').toLowerCase();
  return msg.includes('column') && (msg.includes('does not exist') || msg.includes('schema cache'));
}
