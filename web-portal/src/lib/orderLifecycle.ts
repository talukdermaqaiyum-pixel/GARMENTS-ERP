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

/**
 * Pure lifecycle transition rule (Option A):
 * Completed (output >= qty) -> Running (output > 0 or plan started <= today)
 * -> Planned (future plan exists) -> In Planning (OB ops or SMV approved) -> Open.
 */
export function deriveOrderStatus(params: {
  orderQty: number;
  totalGoodQty: number;
  plans: Pick<LineLoadingPlan, 'start_date'>[];
  hasOperations: boolean;
  hasApprovedStandard: boolean;
  todayIso: string;
}): OrderStyle['status'] {
  const { orderQty, totalGoodQty, plans, hasOperations, hasApprovedStandard, todayIso } = params;

  if (orderQty > 0 && totalGoodQty >= orderQty) {
    return 'Completed';
  }
  if (totalGoodQty > 0) {
    return 'Running';
  }
  if (plans.length > 0) {
    const hasStarted = plans.some((p) => p.start_date <= todayIso);
    return hasStarted ? 'Running' : 'Planned';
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
