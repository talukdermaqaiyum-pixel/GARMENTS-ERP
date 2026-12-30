import type {
  HourlyProduction,
  LineLoadingPlan,
  OrderStyle,
  SewingLine,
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

/**
 * Pure lifecycle transition rule (Phase 3):
 * Completed (output >= qty)
 * -> Running (ONLY when allocated to a line AND totalGoodQty > 0)
 * -> Planned (allocated to a line, no output yet)
 * -> In Planning (OB ops exist or SMV approved)
 * -> Open.
 */
export function deriveOrderStatus(params: {
  orderQty: number;
  totalGoodQty: number;
  plans: Pick<LineLoadingPlan, 'start_date'>[];
  hasOperations: boolean;
  hasApprovedStandard: boolean;
  todayIso?: string;
}): OrderStyle['status'] {
  const { orderQty, totalGoodQty, plans, hasOperations, hasApprovedStandard } = params;

  if (orderQty > 0 && totalGoodQty >= orderQty) {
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
