import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Eye,
  Factory,
  LayoutGrid,
  MoreVertical,
  Package,
  Pencil,
  Plus,
  Search,
  Shirt,
  Target,
  Timer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { isAdminRole, type ErpDataset, type OrderStyle, type StyleComplexity, type UserRole, type WebRoute } from '../types/erp';
import {
  addDaysIso,
  evaluateOrderExFactoryRisk,
  fmtInt,
  fmtNum,
  fmtPct,
  knitFabricKg,
  peakPlanEffByTier,
  requiredMinutes,
} from '../lib/ieFormulas';
import {
  ORDER_STATUS_OPTIONS,
  canOrderBeCompleted,
  getOrderAllocationSummary,
  isSewingDonePendingShipment,
  sumOrderShippedQty,
} from '../lib/orderLifecycle';
import { downloadCsv } from '../lib/exportCsv';
import { TODAY_ISO } from '../data/seedData';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddOrder: (order: Omit<OrderStyle, 'id'>, initialSmv: number) => void;
  onUpdateOrder: (orderId: string, updates: Omit<OrderStyle, 'id'>) => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStyle['status']) => void;
  onDeleteOrder: (orderId: string) => void;
  onQuickAssignLine: (orderId: string) => void;
  onQuickOpenIe: (orderId: string) => void;
  onOpenImport?: () => void;
  onNavigate?: (route: WebRoute) => void;
}

type QuickTab = 'ALL' | 'PLANNING' | 'PRODUCTION' | 'COMPLETED';

const STATUS_PILL_STYLE: Record<OrderStyle['status'], { pill: string; dot: string }> = {
  Open: {
    pill: 'border-slate-200 bg-slate-100/90 text-slate-600',
    dot: 'bg-slate-400',
  },
  'In Planning': {
    pill: 'border-amber-200/90 bg-amber-50 text-amber-700',
    dot: 'bg-amber-500',
  },
  Planned: {
    pill: 'border-blue-200/90 bg-blue-50 text-blue-700',
    dot: 'bg-blue-500',
  },
  Running: {
    pill: 'border-emerald-200/90 bg-emerald-50 text-emerald-700',
    dot: 'bg-emerald-500',
  },
  Completed: {
    pill: 'border-teal-200/90 bg-teal-50 text-teal-700',
    dot: 'bg-teal-500',
  },
};

/** Styled monogram badge matching buyer logos in the reference table */
function buyerMonogram(buyer: string): { text: string; style: string } {
  const clean = buyer.trim();
  const upper = clean.toUpperCase();
  if (upper.startsWith('H&M')) {
    return { text: 'H&M', style: 'bg-red-50 text-red-600 border-red-200/80 font-black italic' };
  }
  if (upper.startsWith('UNIQLO')) {
    return { text: 'UQ', style: 'bg-red-600 text-white border-red-600 font-black' };
  }
  if (upper.startsWith('ZARA')) {
    return { text: 'ZR', style: 'bg-slate-900 text-white border-slate-900 font-serif font-bold' };
  }
  const words = clean.split(/\s+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase();
  const palettes = [
    'bg-blue-50 text-blue-700 border-blue-200/80',
    'bg-teal-50 text-teal-700 border-teal-200/80',
    'bg-indigo-50 text-indigo-700 border-indigo-200/80',
    'bg-slate-100 text-slate-700 border-slate-200',
  ];
  const hash = clean.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return { text: initials || 'PO', style: `${palettes[hash % palettes.length]} font-extrabold` };
}

/** Smooth full-width pastel wave card matching the 4 top KPI cards in the reference */
const OrdersWaveKpiCard: React.FC<{
  title: string;
  value: string;
  sublabel: string;
  tone: 'blue' | 'emerald' | 'purple' | 'amber';
  icon: React.ReactNode;
}> = ({ title, value, sublabel, tone, icon }) => {
  const styles = {
    blue: {
      card: 'border-blue-100/90 bg-gradient-to-br from-[#EAF2FF] via-[#F4F8FF] to-white',
      iconBg: 'bg-blue-600 text-white shadow-blue-500/25',
      sub: 'text-emerald-600',
      stroke: '#3B82F6',
      gradId: 'ordWaveBlue',
    },
    emerald: {
      card: 'border-emerald-100/90 bg-gradient-to-br from-[#E4F8EF] via-[#F2FCF7] to-white',
      iconBg: 'bg-emerald-500 text-white shadow-emerald-500/25',
      sub: 'text-emerald-600',
      stroke: '#10B981',
      gradId: 'ordWaveEmerald',
    },
    purple: {
      card: 'border-purple-100/90 bg-gradient-to-br from-[#F1EBFE] via-[#F8F5FF] to-white',
      iconBg: 'bg-purple-600 text-white shadow-purple-500/25',
      sub: 'text-emerald-600',
      stroke: '#8B5CF6',
      gradId: 'ordWavePurple',
    },
    amber: {
      card: 'border-amber-100/90 bg-gradient-to-br from-[#FEF3E1] via-[#FFF9F0] to-white',
      iconBg: 'bg-amber-500 text-white shadow-amber-500/25',
      sub: 'text-emerald-600',
      stroke: '#F59E0B',
      gradId: 'ordWaveAmber',
    },
  }[tone];

  return (
    <div className={`mes-card relative overflow-hidden rounded-2xl border p-4 ${styles.card}`}>
      <div className="relative z-10 flex items-start gap-3">
        <div
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-full shadow-md ${styles.iconBg}`}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-slate-600">{title}</div>
          <div className="tnum mt-0.5 text-[24px] font-extrabold leading-tight text-slate-900 sm:text-[26px]">
            {value}
          </div>
          <div className={`tnum mt-1 text-[11px] font-bold ${styles.sub}`}>{sublabel}</div>
        </div>
      </div>
    </div>
  );
};

export const OrdersPage: React.FC<Props> = ({
  data,
  role,
  onAddOrder,
  onUpdateOrder,
  onUpdateOrderStatus,
  onDeleteOrder,
  onQuickAssignLine,
  onQuickOpenIe,
  onOpenImport,
  onNavigate,
}) => {
  const canWrite = isAdminRole(role) || role === 'planner';
  const [quickTab, setQuickTab] = useState<QuickTab>('ALL');
  const [query, setQuery] = useState('');
  const [buyerFilter, setBuyerFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [complexityFilter, setComplexityFilter] = useState('ALL');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [viewingOrder, setViewingOrder] = useState<OrderStyle | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OrderStyle | null>(null);

  const [buyer, setBuyer] = useState('');
  const [styleId, setStyleId] = useState('');
  const [poNo, setPoNo] = useState('');
  const [itemCategory, setItemCategory] = useState('Woven Shirt');
  const [commodity, setCommodity] = useState<'WOVEN' | 'KNIT'>('WOVEN');
  const [complexity, setComplexity] = useState<StyleComplexity>('SEMI_CRITICAL');
  const [colors, setColors] = useState('Navy / White');
  const [qty, setQty] = useState(10000);
  const [initialSmv, setInitialSmv] = useState(16.0);
  const [exFactory, setExFactory] = useState(addDaysIso(TODAY_ISO, 28));
  const [status, setStatus] = useState<OrderStyle['status']>('Open');
  const [gsm, setGsm] = useState(200);
  const [dia, setDia] = useState(36);
  const [lossPct, setLossPct] = useState(6);
  const [bodyArea, setBodyArea] = useState(0.85);

  const uniqueBuyers = useMemo(
    () => Array.from(new Set(data.orders.map((o) => o.buyer))).sort(),
    [data.orders],
  );

  const tabCounts = useMemo(() => {
    const all = data.orders.length;
    const planning = data.orders.filter(
      (o) => o.status === 'Open' || o.status === 'In Planning',
    ).length;
    const production = data.orders.filter(
      (o) => o.status === 'Planned' || o.status === 'Running',
    ).length;
    const completed = data.orders.filter((o) => o.status === 'Completed').length;
    return { all, planning, production, completed };
  }, [data.orders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.orders.filter((o) => {
      const mTab =
        quickTab === 'ALL' ||
        (quickTab === 'PLANNING' && (o.status === 'Open' || o.status === 'In Planning')) ||
        (quickTab === 'PRODUCTION' && (o.status === 'Planned' || o.status === 'Running')) ||
        (quickTab === 'COMPLETED' && o.status === 'Completed');
      const mBuyer = buyerFilter === 'ALL' || o.buyer === buyerFilter;
      const mStatus = statusFilter === 'ALL' || o.status === statusFilter;
      const mComp = complexityFilter === 'ALL' || o.complexity === complexityFilter;
      const mQ =
        !q ||
        o.buyer.toLowerCase().includes(q) ||
        o.style_id.toLowerCase().includes(q) ||
        o.po_no.toLowerCase().includes(q) ||
        o.item_category.toLowerCase().includes(q);
      return mTab && mBuyer && mStatus && mComp && mQ;
    });
  }, [data.orders, quickTab, query, buyerFilter, statusFilter, complexityFilter]);

  const holidaySet = useMemo(() => new Set(data.holidays.map((h) => h.date)), [data.holidays]);

  const orderRiskMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateOrderExFactoryRisk>>();
    data.orders.forEach((o) => {
      const alloc = getOrderAllocationSummary(o.id, o.qty, data.plans, data.lines, data.production);
      const orderPlans = data.plans.filter((p) => p.order_style_id === o.id);
      const maxProjectedEndIso = orderPlans.reduce<string | null>(
        (max, p) => (!max || p.projected_end > max ? p.projected_end : max),
        null,
      );
      const shippedQty = sumOrderShippedQty(o.id, data.wipLogs);
      map.set(
        o.id,
        evaluateOrderExFactoryRisk({
          orderQty: o.qty,
          allocatedQty: alloc.allocatedQty,
          producedQty: alloc.producedQty,
          shippedQty,
          status: o.status,
          exFactoryIso: o.ex_factory,
          asOfIso: TODAY_ISO,
          maxProjectedEndIso,
          holidays: holidaySet,
        }),
      );
    });
    return map;
  }, [data.orders, data.plans, data.lines, data.production, data.wipLogs, holidaySet]);

  const redAlertOrders = useMemo(
    () =>
      filtered
        .map((o) => ({ order: o, risk: orderRiskMap.get(o.id)! }))
        .filter(({ risk }) => risk && risk.isRedAlert)
        .sort((a, b) => a.risk.workingDaysLeft - b.risk.workingDaysLeft),
    [filtered, orderRiskMap],
  );

  const metrics = useMemo(() => {
    let totalPcs = 0;
    let totalProduced = 0;
    let totalAllocated = 0;
    let totalReqMin = 0;
    let smvSum = 0;
    let smvCount = 0;
    let approvedSmvCount = 0;
    let scheduledOrAtRiskCount = 0;
    let onScheduleCount = 0;

    filtered.forEach((o) => {
      totalPcs += o.qty;
      const std = data.standards.find((st) => st.order_style_id === o.id);
      const smv = std?.smv ?? 18;
      totalReqMin += requiredMinutes(o.qty, smv);
      if (std) {
        smvSum += std.smv;
        smvCount += 1;
        if (std.status === 'APPROVED') approvedSmvCount += 1;
      }
      const alloc = getOrderAllocationSummary(o.id, o.qty, data.plans, data.lines, data.production);
      totalProduced += alloc.producedQty;
      totalAllocated += Math.min(o.qty, alloc.allocatedQty);

      const risk = orderRiskMap.get(o.id);
      if (risk && (alloc.allocatedQty > 0 || o.status === 'Completed' || risk.isRedAlert)) {
        scheduledOrAtRiskCount += 1;
        if (!risk.isRedAlert) onScheduleCount += 1;
      }
    });

    const hasScheduleHealthData = scheduledOrAtRiskCount > 0;
    const onTimePct = hasScheduleHealthData ? (onScheduleCount / scheduledOrAtRiskCount) * 100 : 0;
    const prodProgressPct = totalPcs > 0 ? (totalProduced / totalPcs) * 100 : 0;
    const allocPct = totalPcs > 0 ? (totalAllocated / totalPcs) * 100 : 0;
    const avgSmv = smvCount > 0 ? smvSum / smvCount : 0;
    const knitCount = filtered.filter((o) => o.commodity === 'KNIT').length;
    const wovenCount = filtered.filter((o) => o.commodity === 'WOVEN').length;

    return {
      totalPcs,
      totalProduced,
      totalAllocated,
      totalReqMin,
      hasScheduleHealthData,
      onTimePct,
      onTimeCount: onScheduleCount,
      scheduledOrAtRiskCount,
      prodProgressPct,
      allocPct,
      avgSmv,
      smvCount,
      approvedSmvCount,
      knitCount,
      wovenCount,
    };
  }, [filtered, data.standards, data.plans, data.lines, data.production, orderRiskMap]);

  const openCreateModal = () => {
    setEditingOrder(null);
    setBuyer('');
    setStyleId('');
    setPoNo('');
    setItemCategory('Woven Shirt');
    setCommodity('WOVEN');
    setComplexity('SEMI_CRITICAL');
    setColors('Navy / White');
    setQty(10000);
    setInitialSmv(16.0);
    setExFactory(addDaysIso(TODAY_ISO, 28));
    setStatus('Open');
    setGsm(200);
    setDia(36);
    setLossPct(6);
    setBodyArea(0.85);
    setShowModal(true);
  };

  const openEditModal = (o: OrderStyle) => {
    setOpenMenuId(null);
    setViewingOrder(null);
    setEditingOrder(o);
    setBuyer(o.buyer);
    setStyleId(o.style_id);
    setPoNo(o.po_no);
    setItemCategory(o.item_category);
    setCommodity(o.commodity);
    setComplexity(o.complexity);
    setColors(o.colors);
    setQty(o.qty);
    setExFactory(o.ex_factory);
    setStatus(o.status);
    setGsm(o.gsm || 200);
    setDia(o.dia || 36);
    setLossPct(o.loss_pct || 6);
    setBodyArea(o.body_area_m2 || 0.85);
    setShowModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!buyer.trim() || !styleId.trim() || !poNo.trim()) return;

    const payload: Omit<OrderStyle, 'id'> = {
      buyer: buyer.trim(),
      style_id: styleId.trim().toUpperCase(),
      po_no: poNo.trim().toUpperCase(),
      item_category: itemCategory.trim() || 'Garment',
      commodity,
      complexity,
      colors: colors.trim() || 'Assorted',
      qty: Math.max(1, qty),
      ex_factory: exFactory,
      gsm: commodity === 'KNIT' ? gsm : 0,
      dia: commodity === 'KNIT' ? dia : 0,
      loss_pct: commodity === 'KNIT' ? lossPct : 0,
      body_area_m2: bodyArea,
      status: editingOrder ? status : 'Open',
    };

    if (editingOrder) {
      onUpdateOrder(editingOrder.id, payload);
    } else {
      onAddOrder(payload, Math.max(1, initialSmv));
    }

    setShowModal(false);
    setEditingOrder(null);
  };

  const handleDeleteClick = (o: OrderStyle) => {
    setOpenMenuId(null);
    const stdCount = data.standards.filter((s) => s.order_style_id === o.id).length;
    const planCount = data.plans.filter((p) => p.order_style_id === o.id).length;
    const prodCount = data.production.filter((p) => p.order_style_id === o.id).length;
    const qcCount = data.qc.filter((q) => q.order_style_id === o.id).length;
    const details = [
      stdCount > 0 ? `${stdCount} IE standard` : null,
      planCount > 0 ? `${planCount} line plan(s)` : null,
      prodCount > 0 ? `${prodCount} production log(s)` : null,
      qcCount > 0 ? `${qcCount} QC inspection(s)` : null,
    ].filter(Boolean);
    const suffix = details.length > 0
      ? ` This will also remove: ${details.join(', ')}.`
      : ' Linked IE records will also be removed.';
    const ok = window.confirm(`Delete order ${o.buyer} / ${o.style_id} (${o.po_no})?${suffix}`);
    if (ok) {
      if (viewingOrder?.id === o.id) setViewingOrder(null);
      onDeleteOrder(o.id);
    }
  };

  const handleExport = () => {
    downloadCsv(`garments_mes_orders_${TODAY_ISO}.csv`, [
      [
        'Buyer',
        'Style ID',
        'PO Number',
        'Item',
        'Commodity',
        'Complexity',
        'Qty',
        'Allocated Qty',
        'Remaining Qty',
        'Produced Qty',
        'Assigned Lines',
        'SMV',
        'Peak Plan Eff%',
        'Ex-Factory',
        'Status',
      ],
      ...filtered.map((o) => {
        const std = data.standards.find((s) => s.order_style_id === o.id);
        const alloc = getOrderAllocationSummary(o.id, o.qty, data.plans, data.lines, data.production);
        return [
          o.buyer,
          o.style_id,
          o.po_no,
          o.item_category,
          o.commodity,
          o.complexity,
          o.qty,
          alloc.allocatedQty,
          alloc.remainingQty,
          alloc.producedQty,
          alloc.assignedLineLabel,
          std?.smv ?? 0,
          std ? peakPlanEffByTier(o.complexity, std.smv) : 0,
          o.ex_factory,
          o.status,
        ];
      }),
    ]);
  };

  return (
    <div className="space-y-5" onClick={() => openMenuId && setOpenMenuId(null)}>
      {/* Top Dark Navy / Teal Hero Banner Card matching Reference */}
      <div className="mes-card relative overflow-hidden rounded-2xl bg-[#071D37] px-5 py-5 text-white sm:px-6">
        <img
          src="/hero-sewing-banner.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-45"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#061A33] via-[#0B2D52]/90 to-[#0C7D85]/55"
        />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-teal-400/35 bg-teal-500/15 text-[#2DD4BF] backdrop-blur-xs">
              <Shirt className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-white">
                Orders &amp; Styles
              </h2>
              <p className="mt-0.5 text-xs text-slate-200/90">
                Manage orders, track styles and monitor progress efficiently.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3.5 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-white/20"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            {canWrite && onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-teal-300/40 bg-teal-400/15 px-3.5 text-xs font-bold text-teal-100 backdrop-blur-xs transition hover:bg-teal-400/25"
              >
                <Upload className="h-3.5 w-3.5" /> Import Excel/CSV
              </button>
            )}
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('loading')}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-extrabold text-[#0A3B52] shadow-md transition hover:bg-teal-50"
              >
                View Planning <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4 Pastel Wave KPI Cards Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <OrdersWaveKpiCard
          title="Active Orders"
          value={fmtInt(filtered.length)}
          sublabel={`${metrics.knitCount} Knit · ${metrics.wovenCount} Woven`}
          tone="blue"
          icon={<ClipboardList className="h-5 w-5" />}
        />

        <OrdersWaveKpiCard
          title="Total Order Quantity"
          value={`${fmtInt(metrics.totalPcs)} pcs`}
          sublabel={`${fmtInt(metrics.totalAllocated)} loaded (${fmtPct(metrics.allocPct, 0)})`}
          tone="emerald"
          icon={<Package className="h-5 w-5" />}
        />

        <OrdersWaveKpiCard
          title="Total Required Minutes"
          value={`${fmtInt(metrics.totalReqMin)} min`}
          sublabel={`≈ ${fmtNum(metrics.totalReqMin / 60, 0)} standard sewing hrs`}
          tone="purple"
          icon={<Clock className="h-5 w-5" />}
        />

        <OrdersWaveKpiCard
          title="On-Time Delivery"
          value={metrics.hasScheduleHealthData ? fmtPct(metrics.onTimePct, 1) : 'No data'}
          sublabel={
            metrics.hasScheduleHealthData
              ? `${metrics.onTimeCount}/${metrics.scheduledOrAtRiskCount} scheduled/at-risk on time`
              : 'No line allocations or near-term risks'
          }
          tone="amber"
          icon={<CheckCircle2 className="h-5 w-5" />}
        />
      </div>

      {/* Red Alert Banner for Unallocated or Late-Risk Orders Near Ex-Factory Date */}
      {redAlertOrders.length > 0 && (
        <div className="rounded-2xl border border-red-300 bg-[#FFF0F0] p-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
                <AlertTriangle className="h-4 w-4" />
              </span>
              <div>
                <div className="text-sm font-extrabold text-red-950">
                  {redAlertOrders.length} Order{redAlertOrders.length > 1 ? 's' : ''} at Ex-Factory Risk (Unallocated or Late)
                </div>
                <div className="mt-1 flex flex-wrap gap-2 text-xs text-red-900">
                  {redAlertOrders.slice(0, 4).map(({ order, risk }) => (
                    <span
                      key={order.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white/90 px-2.5 py-1 text-[11px] font-bold text-red-800"
                    >
                      <span>{order.style_id}</span>
                      <span className="text-red-400">·</span>
                      <span>{risk.label}</span>
                      <span className="tnum text-red-600">(Ex {order.ex_factory})</span>
                    </span>
                  ))}
                  {redAlertOrders.length > 4 && (
                    <span className="self-center text-[11px] font-bold text-red-700">
                      +{redAlertOrders.length - 4} more
                    </span>
                  )}
                </div>
              </div>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('loading')}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-xs font-bold text-white shadow-xs transition hover:bg-red-700"
              >
                Allocate on Line Gantt <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter Tabs + Search + Dropdowns + New Order Bar */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        {/* Left: Status Quick Pill Tabs (horizontally scrollable on mobile) */}
        <div className="no-scrollbar -mx-1 flex flex-nowrap items-center gap-2 overflow-x-auto px-1 pb-0.5 sm:flex-wrap sm:overflow-visible">
          {[
            { id: 'ALL' as QuickTab, label: `All Orders (${tabCounts.all})`, icon: LayoutGrid },
            { id: 'PLANNING' as QuickTab, label: `In Planning (${tabCounts.planning})`, icon: Clock },
            { id: 'PRODUCTION' as QuickTab, label: `In Production (${tabCounts.production})`, icon: Factory },
            { id: 'COMPLETED' as QuickTab, label: `Completed (${tabCounts.completed})`, icon: CheckCircle2 },
          ].map((tab) => {
            const active = quickTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setQuickTab(tab.id)}
                className={`inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-xs font-bold transition ${
                  active
                    ? 'bg-[#0D7C86] text-white shadow-sm shadow-teal-900/15'
                    : 'border border-slate-200/90 bg-white/95 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-white' : 'text-slate-400'}`} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Right: Search + Buyer/Status/Tier Dropdowns + New Order CTA */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <div className="relative col-span-2 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by buyer, style, PO..."
              className="h-10 w-full rounded-xl border border-slate-200/90 bg-white/95 pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-[#0D7C86]"
            />
          </div>

          <select
            value={buyerFilter}
            onChange={(e) => setBuyerFilter(e.target.value)}
            aria-label="Filter by buyer"
            className="h-10 rounded-xl border border-slate-200/90 bg-white/95 px-3 text-xs font-semibold text-slate-700 focus:border-[#0D7C86] focus:outline-none"
          >
            <option value="ALL">Buyer</option>
            {uniqueBuyers.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="h-10 rounded-xl border border-slate-200/90 bg-white/95 px-3 text-xs font-semibold text-slate-700 focus:border-[#0D7C86] focus:outline-none"
          >
            <option value="ALL">Status</option>
            {ORDER_STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={complexityFilter}
            onChange={(e) => setComplexityFilter(e.target.value)}
            aria-label="Filter by complexity tier"
            className="h-10 rounded-xl border border-slate-200/90 bg-white/95 px-3 text-xs font-semibold text-slate-700 focus:border-[#0D7C86] focus:outline-none"
          >
            <option value="ALL">Tier</option>
            <option value="BASIC">Basic</option>
            <option value="SEMI_CRITICAL">Semi-Critical</option>
            <option value="CRITICAL">Critical</option>
          </select>

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('capacity')}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-3.5 text-xs font-bold text-slate-700 transition hover:bg-teal-50 hover:border-teal-200 hover:text-teal-800"
              title="Check monthly factory capacity before booking large orders"
            >
              <CalendarRange className="h-3.5 w-3.5 text-[#0D7C86]" /> Check Capacity
            </button>
          )}

          {canWrite && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#0D7C86] px-4 text-xs font-bold text-white shadow-sm shadow-teal-900/15 transition hover:bg-[#09646D]"
            >
              <Plus className="h-4 w-4" /> New Order
            </button>
          )}
        </div>
      </div>

      {/* Mobile Responsive Orders Card List (< md) */}
      <div className="space-y-3 md:hidden">
        {filtered.map((o) => {
          const std = data.standards.find((s) => s.order_style_id === o.id);
          const alloc = getOrderAllocationSummary(
            o.id,
            o.qty,
            data.plans,
            data.lines,
            data.production,
          );
          const isSmvApproved = std?.status === 'APPROVED';
          const mono = buyerMonogram(o.buyer);
          const tierLabel =
            o.complexity === 'CRITICAL'
              ? 'Critical'
              : o.complexity === 'SEMI_CRITICAL'
                ? 'Semi-Crit'
                : 'Basic';
          const stStyle = STATUS_PILL_STYLE[o.status];
          const risk = orderRiskMap.get(o.id);
          const tierEff = std ? peakPlanEffByTier(o.complexity, std.smv) : null;
          const shippedQty = sumOrderShippedQty(o.id, data.wipLogs);
          const pendingShip = isSewingDonePendingShipment(o.qty, alloc.producedQty, shippedQty);

          return (
            <div
              key={`mob-${o.id}`}
              className={`mes-card rounded-2xl border p-4 ${
                risk?.isRedAlert ? 'border-red-200 bg-red-50/40' : 'border-white/90 bg-white'
              }`}
            >
              {/* Top Row: Buyer + Style/PO + Status */}
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`grid h-9 w-10 shrink-0 place-items-center rounded-lg border text-[10px] tracking-tight ${mono.style}`}
                  >
                    {mono.text}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold text-slate-900">
                      {o.style_id}{' '}
                      <span className="font-mono text-[11px] font-semibold text-blue-700">
                        {o.po_no}
                      </span>
                    </div>
                    <div className="truncate text-xs font-medium text-slate-500">
                      {o.buyer} · {o.item_category} ({tierLabel})
                    </div>
                  </div>
                </div>
              </div>

              {/* Risk Badge & Pending Shipment Badge */}
              {risk?.isRedAlert && (
                <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-red-100 px-2.5 py-0.5 text-[10px] font-extrabold text-red-800">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  {risk.label} · Ex {o.ex_factory}
                </div>
              )}
              {pendingShip && (
                <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                  Sewing Done · Pending Shipment ({fmtInt(shippedQty)}/{fmtInt(o.qty)})
                </div>
              )}

              {/* 2x2 Key Metrics Grid */}
              <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-50/90 p-2.5 text-[11px]">
                <div>
                  <div className="text-[10px] font-semibold uppercase text-slate-400">Qty / Output</div>
                  <div className="tnum font-extrabold text-slate-900">
                    {fmtInt(o.qty)}{' '}
                    <span className="font-semibold text-slate-500">
                      ({fmtNum(alloc.progressPct, 0)}%)
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase text-slate-400">SMV / Peak Eff</div>
                  <div className="tnum font-bold text-slate-800">
                    {std ? (
                      <>
                        {fmtNum(std.smv, 2)}m ·{' '}
                        <span className={isSmvApproved ? 'text-emerald-700' : 'text-amber-700'}>
                          {tierEff}%{!isSmvApproved ? ' (Draft)' : ''}
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-400">--</span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase text-slate-400">Assigned Line(s)</div>
                  <div className="truncate font-bold text-slate-800">
                    {alloc.allocatedQty > 0 ? alloc.assignedLineLabel : 'Unassigned'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase text-slate-400">Ex-Factory</div>
                  <div className={`tnum font-bold ${risk?.isRedAlert ? 'text-red-700' : 'text-slate-800'}`}>
                    {o.ex_factory}
                  </div>
                </div>
              </div>

              {/* Status + Quick Actions */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                {canWrite ? (
                  <div className="relative inline-flex items-center">
                    <span
                      className={`pointer-events-none absolute left-2.5 h-2 w-2 rounded-full ${stStyle.dot}`}
                    />
                    <select
                      aria-label={`Change status for ${o.style_id}`}
                      value={o.status}
                      onChange={(e) =>
                        onUpdateOrderStatus(o.id, e.target.value as OrderStyle['status'])
                      }
                      className={`min-h-[34px] cursor-pointer rounded-full border py-1 pl-6 pr-3 text-[11px] font-bold outline-none ${stStyle.pill}`}
                    >
                      {ORDER_STATUS_OPTIONS.map((st) => {
                        const plannedBlocked = st === 'Planned' && alloc.allocatedQty === 0;
                        const runningBlocked =
                          st === 'Running' &&
                          !(alloc.allocatedQty > 0 && alloc.producedQty > 0);
                        const completedBlocked =
                          st === 'Completed' && !canOrderBeCompleted(o.qty, shippedQty);
                        return (
                          <option
                            key={st}
                            value={st}
                            disabled={plannedBlocked || runningBlocked || completedBlocked}
                            className="bg-white text-slate-800"
                          >
                            {completedBlocked
                              ? 'Completed (needs shipment)'
                              : runningBlocked
                                ? 'Running (needs line + output)'
                                : plannedBlocked
                                  ? 'Planned (needs line)'
                                  : st}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${stStyle.pill}`}
                  >
                    <span className={`h-2 w-2 rounded-full ${stStyle.dot}`} />
                    {o.status}
                  </span>
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setViewingOrder(o)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-sky-50 hover:text-blue-700"
                    aria-label={`View ${o.style_id}`}
                    title="View"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  {canWrite && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(o)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        aria-label={`Edit ${o.style_id}`}
                        title="Edit"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickOpenIe(o.id)}
                        className="inline-flex h-9 items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 text-[11px] font-bold text-amber-800"
                      >
                        IE
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickAssignLine(o.id)}
                        className="inline-flex h-9 items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 text-[11px] font-bold text-teal-800"
                      >
                        Gantt
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteClick(o)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600"
                        aria-label={`Delete ${o.style_id}`}
                        title="Delete"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="mes-card rounded-2xl border border-white/85 bg-white px-4 py-10 text-center text-xs text-slate-400">
            No orders match the current filter.
          </div>
        )}
      </div>

      {/* Main Orders Register Table Card (md+) */}
      <div className="mes-card hidden overflow-hidden rounded-2xl border border-white/85 bg-white md:block">
        <div className="erp-scroll overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-[#EEF4FA] text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                <th className="px-3.5 py-3.5 text-center">#</th>
                <th className="px-3.5 py-3.5">Buyer</th>
                <th className="px-3.5 py-3.5">Style / PO</th>
                <th className="px-3.5 py-3.5">Item &amp; Tier</th>
                <th className="px-3.5 py-3.5">Qty / Output</th>
                <th className="px-3.5 py-3.5">SMV / Peak Eff</th>
                <th className="px-3.5 py-3.5">Fabric Info</th>
                <th className="px-3.5 py-3.5">Ex-Factory</th>
                <th className="px-3.5 py-3.5">Assigned Line(s)</th>
                <th className="px-3.5 py-3.5">Status</th>
                <th className="px-3.5 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((o, idx) => {
                const std = data.standards.find((s) => s.order_style_id === o.id);
                const alloc = getOrderAllocationSummary(
                  o.id,
                  o.qty,
                  data.plans,
                  data.lines,
                  data.production,
                );
                const isSmvApproved = std?.status === 'APPROVED';
                const mono = buyerMonogram(o.buyer);
                const tierLabel =
                  o.complexity === 'CRITICAL'
                    ? 'Critical'
                    : o.complexity === 'SEMI_CRITICAL'
                      ? 'Semi-Crit'
                      : 'Basic';
                const stStyle = STATUS_PILL_STYLE[o.status];
                const risk = orderRiskMap.get(o.id);
                const shippedQty = sumOrderShippedQty(o.id, data.wipLogs);
                const pendingShip = isSewingDonePendingShipment(o.qty, alloc.producedQty, shippedQty);

                return (
                  <tr
                    key={o.id}
                    className={`transition hover:bg-sky-50/45 ${risk?.isRedAlert ? 'bg-red-50/45' : ''}`}
                  >
                    <td className="tnum px-3.5 py-3.5 text-center font-bold text-slate-500">
                      {idx + 1}
                    </td>

                    <td className="px-3.5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`grid h-7 w-9 shrink-0 place-items-center rounded-md border text-[10px] tracking-tight ${mono.style}`}
                        >
                          {mono.text}
                        </span>
                        <span className="font-bold text-slate-900">{o.buyer}</span>
                      </div>
                    </td>

                    <td className="px-3.5 py-3.5">
                      <div className="font-extrabold text-slate-900">{o.style_id}</div>
                      <div className="font-mono text-[11px] font-semibold text-blue-700">
                        {o.po_no}
                      </div>
                    </td>

                    <td className="px-3.5 py-3.5">
                      {o.complexity === 'SEMI_CRITICAL' || o.complexity === 'CRITICAL' ? (
                        <div
                          className={`inline-block rounded-lg border px-2.5 py-1 ${
                            o.complexity === 'CRITICAL'
                              ? 'border-red-200/80 bg-red-50/80 text-red-900'
                              : 'border-amber-200/80 bg-amber-50/80 text-amber-950'
                          }`}
                        >
                          <div className="font-bold leading-tight">{o.item_category}</div>
                          <div className="text-[10px] font-semibold opacity-80">{tierLabel}</div>
                        </div>
                      ) : (
                        <div>
                          <div className="font-semibold text-slate-800">{o.item_category}</div>
                          <div className="text-[10px] font-medium text-slate-500">{tierLabel}</div>
                        </div>
                      )}
                    </td>

                    <td className="tnum px-3.5 py-3.5">
                      <div className="font-extrabold text-slate-900">{fmtInt(o.qty)}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Out: {fmtInt(alloc.producedQty)} ({fmtNum(alloc.progressPct, 0)}%)
                      </div>
                    </td>

                    <td className="tnum px-3.5 py-3.5">
                      {std ? (() => {
                        const tierEff = peakPlanEffByTier(o.complexity, std.smv);
                        return (
                        <div className="min-w-[115px]">
                          <div className="flex items-center gap-1 text-[11px] font-bold text-slate-900">
                            <span>{fmtNum(std.smv, 2)}m</span>
                            <span className="text-slate-400">•</span>
                            <span className={isSmvApproved ? 'text-emerald-700' : 'text-amber-700'}>
                              {tierEff}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-slate-200/90">
                            <div
                              className={`h-full rounded-full ${
                                isSmvApproved ? 'bg-emerald-500' : 'bg-amber-400'
                              }`}
                              style={{ width: `${Math.min(100, tierEff)}%` }}
                            />
                          </div>
                          {!isSmvApproved && (
                            <div className="mt-0.5 text-[10px] font-bold text-amber-700">
                              Draft SMV
                            </div>
                          )}
                        </div>
                        );
                      })() : (
                        <span className="text-slate-400">--</span>
                      )}
                    </td>

                    <td className="px-3.5 py-3.5 text-[11px]">
                      {o.commodity === 'KNIT' ? (
                        <div>
                          <span className="font-bold text-blue-700">KNIT - {o.gsm} GSM</span>
                          <div className="text-[10px] text-slate-500">{o.colors}</div>
                        </div>
                      ) : (
                        <div>
                          <span className="font-bold text-slate-800">WOVEN -</span>
                          <div className="font-medium text-blue-700">{o.colors}</div>
                        </div>
                      )}
                    </td>

                    <td className="tnum px-3.5 py-3.5">
                      <div className={`font-bold ${risk?.isRedAlert ? 'text-red-700' : 'text-slate-800'}`}>
                        {o.ex_factory}
                      </div>
                      {risk?.isRedAlert && (
                        <div
                          title={risk.reason}
                          className="mt-1 inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-100 px-2 py-0.5 text-[10px] font-extrabold text-red-800"
                        >
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          {risk.label}
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-3.5">
                      <div className="font-bold text-slate-800">
                        {alloc.allocatedQty > 0 ? alloc.assignedLineLabel : 'Unassigned'}
                      </div>
                      {alloc.allocatedQty > 0 && alloc.remainingQty > 0 && (
                        <div className="tnum text-[10px] font-semibold text-amber-700">
                          {fmtInt(alloc.remainingQty)} pcs left
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-3.5">
                      {canWrite ? (
                        <div className="space-y-1">
                          <div className="relative inline-flex items-center">
                            <span
                              className={`pointer-events-none absolute left-2.5 h-2 w-2 rounded-full ${stStyle.dot}`}
                            />
                            <select
                              aria-label={`Change status for ${o.style_id}`}
                              value={o.status}
                              onChange={(e) =>
                                onUpdateOrderStatus(o.id, e.target.value as OrderStyle['status'])
                              }
                              className={`cursor-pointer rounded-full border py-1 pl-6 pr-3 text-[11px] font-bold outline-none focus:ring-2 focus:ring-teal-500/25 ${stStyle.pill}`}
                            >
                              {ORDER_STATUS_OPTIONS.map((st) => {
                                const plannedBlocked = st === 'Planned' && alloc.allocatedQty === 0;
                                const runningBlocked =
                                  st === 'Running' &&
                                  !(alloc.allocatedQty > 0 && alloc.producedQty > 0);
                                const completedBlocked =
                                  st === 'Completed' && !canOrderBeCompleted(o.qty, shippedQty);
                                return (
                                  <option
                                    key={st}
                                    value={st}
                                    disabled={plannedBlocked || runningBlocked || completedBlocked}
                                    className="bg-white text-slate-800"
                                  >
                                    {completedBlocked
                                      ? 'Completed (needs shipment)'
                                      : runningBlocked
                                        ? 'Running (needs line + output)'
                                        : plannedBlocked
                                          ? 'Planned (needs line)'
                                          : st}
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                          {pendingShip && (
                            <div className="text-[10px] font-bold text-amber-700">
                              Sewing Done · Pending Ship
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${stStyle.pill}`}
                          >
                            <span className={`h-2 w-2 rounded-full ${stStyle.dot}`} />
                            {o.status}
                          </span>
                          {pendingShip && (
                            <div className="text-[10px] font-bold text-amber-700">
                              Sewing Done · Pending Ship
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-3.5 text-right">
                      <div className="relative inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setViewingOrder(o)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-sky-100/80 hover:text-blue-700"
                          aria-label={`View ${o.style_id}`}
                          title="View order summary"
                        >
                          <Eye className="h-4 w-4" />
                        </button>

                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(o)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                              aria-label={`Edit ${o.style_id}`}
                              title="Edit order"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuId((prev) => (prev === o.id ? null : o.id));
                              }}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                              aria-label={`More actions for ${o.style_id}`}
                              title="More actions"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>

                            {openMenuId === o.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 top-9 z-30 w-44 rounded-xl border border-slate-200 bg-white p-1.5 text-left text-xs shadow-xl"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onQuickOpenIe(o.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 font-semibold text-slate-700 hover:bg-amber-50 hover:text-amber-800"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 text-amber-600" />
                                  {isSmvApproved ? 'Open IE & OB' : 'Approve SMV'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onQuickAssignLine(o.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 font-semibold text-slate-700 hover:bg-teal-50 hover:text-teal-800"
                                >
                                  <ArrowRight className="h-3.5 w-3.5 text-teal-600" />
                                  Assign Line (Gantt)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteClick(o)}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 font-semibold text-red-600 hover:bg-red-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Delete Order
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-slate-400">
                    No orders match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom 4-Card Analytics & Executive CTA Row matching Reference */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Production Progress */}
        <div className="mes-card relative overflow-hidden rounded-2xl border border-white/85 bg-gradient-to-br from-white via-[#F6FAFF] to-[#EEF5FE] p-4">
          <Shirt
            className="pointer-events-none absolute -bottom-2 right-2 h-20 w-20 text-blue-200/55"
            aria-hidden="true"
          />
          <div className="relative z-10 pr-14">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <span className="grid h-6 w-6 place-items-center rounded-md bg-blue-100 text-blue-600">
                <BarChart3 className="h-3.5 w-3.5" />
              </span>
              Production Progress
            </div>
            <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">
              {metrics.totalProduced > 0 ? fmtPct(metrics.prodProgressPct, 1) : 'No data'}
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
              <div
                className="h-full rounded-full bg-[#0D9488] transition-all duration-300"
                style={{ width: `${metrics.totalProduced > 0 ? Math.min(100, Math.max(5, metrics.prodProgressPct)) : 0}%` }}
              />
            </div>
            <div className="tnum mt-1.5 text-[11px] font-bold text-emerald-700">
              {metrics.totalProduced > 0
                ? `${fmtInt(metrics.totalProduced)} / ${fmtInt(metrics.totalPcs)} pcs sewn`
                : 'No sewing output logged yet'}
            </div>
          </div>
        </div>

        {/* Card 2: Target vs Achieved / Plan Coverage */}
        <div className="mes-card relative overflow-hidden rounded-2xl border border-white/85 bg-gradient-to-br from-white via-[#F5F9FF] to-[#ECF4FE] p-4">
          <Target
            className="pointer-events-none absolute -bottom-2 right-2 h-20 w-20 text-blue-200/55"
            aria-hidden="true"
          />
          <div className="relative z-10 pr-14">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <span className="grid h-6 w-6 place-items-center rounded-md bg-sky-100 text-blue-600">
                <Target className="h-3.5 w-3.5" />
              </span>
              Plan Allocation Coverage
            </div>
            <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">
              {metrics.totalAllocated > 0 ? fmtPct(metrics.allocPct, 1) : 'No data'}
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-300"
                style={{ width: `${metrics.totalAllocated > 0 ? Math.min(100, Math.max(5, metrics.allocPct)) : 0}%` }}
              />
            </div>
            <div className="tnum mt-1.5 text-[11px] font-bold text-blue-700">
              {metrics.totalAllocated > 0
                ? `${fmtInt(metrics.totalAllocated)} pcs scheduled on lines`
                : 'No lines allocated yet'}
            </div>
          </div>
        </div>

        {/* Card 3: Avg. SMV */}
        <div className="mes-card relative overflow-hidden rounded-2xl border border-white/85 bg-gradient-to-br from-white via-[#F8F5FF] to-[#F1ECFE] p-4">
          <Timer
            className="pointer-events-none absolute -bottom-2 right-2 h-20 w-20 text-purple-200/60"
            aria-hidden="true"
          />
          <div className="relative z-10 pr-14">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <span className="grid h-6 w-6 place-items-center rounded-md bg-purple-100 text-purple-600">
                <Clock className="h-3.5 w-3.5" />
              </span>
              Avg. SMV
            </div>
            <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">
              {metrics.smvCount > 0 ? `${fmtNum(metrics.avgSmv, 1)} min` : 'No data'}
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
              <div
                className="h-full rounded-full bg-purple-500 transition-all duration-300"
                style={{
                  width: `${
                    filtered.length > 0
                      ? Math.min(100, (metrics.approvedSmvCount / filtered.length) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
            <div className="tnum mt-1.5 text-[11px] font-bold text-purple-700">
              {metrics.approvedSmvCount}/{filtered.length} SMV approved by IE
            </div>
          </div>
        </div>

        {/* Card 4: Dark Teal Executive CTA Card */}
        <div className="mes-card relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#062B41] via-[#0B5468] to-[#0E8D91] p-4 text-white">
          <svg
            viewBox="0 0 180 120"
            className="pointer-events-none absolute inset-y-0 right-0 h-full w-40 opacity-35"
            aria-hidden="true"
          >
            <path
              d="M35 120 C58 70, 95 45, 180 28 L180 120 Z"
              fill="#2DD4BF"
              fillOpacity="0.45"
            />
            <path
              d="M70 120 C95 82, 130 62, 180 56 L180 120 Z"
              fill="#0F172A"
              fillOpacity="0.35"
            />
          </svg>
          <div className="relative z-10 flex h-full flex-col justify-between gap-3">
            <div className="text-[15px] font-extrabold leading-snug tracking-tight">
              Deliver Excellence
              <br />
              in Every Stitch
            </div>
            <div>
              <button
                type="button"
                onClick={() => onNavigate?.('reports')}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-extrabold text-[#0A3B52] shadow-sm transition hover:bg-teal-50"
              >
                View Reports <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Order Details Modal (Eye Icon) */}
      {viewingOrder && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4 backdrop-blur-xs"
          onClick={() => setViewingOrder(null)}
        >
          {(() => {
            const std = data.standards.find((s) => s.order_style_id === viewingOrder.id);
            const alloc = getOrderAllocationSummary(
              viewingOrder.id,
              viewingOrder.qty,
              data.plans,
              data.lines,
              data.production,
            );
            const fabricKg =
              viewingOrder.commodity === 'KNIT'
                ? knitFabricKg(
                    viewingOrder.body_area_m2,
                    viewingOrder.gsm,
                    viewingOrder.qty,
                    viewingOrder.loss_pct,
                  )
                : 0;
            return (
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
              >
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700">
                      {viewingOrder.buyer} · {viewingOrder.po_no}
                    </div>
                    <h3 className="text-lg font-extrabold text-slate-900">
                      {viewingOrder.style_id} — {viewingOrder.item_category}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingOrder(null)}
                    aria-label="Close details"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-slate-50 p-3">
                    <div className="text-slate-500">Order Qty / Produced</div>
                    <div className="tnum mt-1 font-extrabold text-slate-900">
                      {fmtInt(viewingOrder.qty)} pcs · Out {fmtInt(alloc.producedQty)} ({fmtNum(alloc.progressPct, 0)}%)
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <div className="text-slate-500">Ex-Factory Date</div>
                    <div className="tnum mt-1 font-extrabold text-slate-900">
                      {viewingOrder.ex_factory}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <div className="text-slate-500">IE SMV &amp; Peak Plan Eff</div>
                    <div className="tnum mt-1 font-extrabold text-slate-900">
                      {std
                        ? `${fmtNum(std.smv, 2)} min · ${peakPlanEffByTier(viewingOrder.complexity, std.smv)}% (${std.status})`
                        : 'Not set'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <div className="text-slate-500">Assigned Sewing Line(s)</div>
                    <div className="mt-1 font-extrabold text-slate-900">
                      {alloc.allocatedQty > 0 ? alloc.assignedLineLabel : 'Not assigned'}
                    </div>
                  </div>
                  <div className="col-span-2 rounded-xl bg-slate-50 p-3">
                    <div className="text-slate-500">Fabric &amp; Colors</div>
                    <div className="mt-1 font-semibold text-slate-900">
                      {viewingOrder.commodity} · {viewingOrder.colors}
                      {viewingOrder.commodity === 'KNIT'
                        ? ` · ${viewingOrder.gsm} GSM · ${viewingOrder.dia}" Dia (Est. ${fmtInt(fabricKg)} kg)`
                        : ''}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const id = viewingOrder.id;
                      setViewingOrder(null);
                      onQuickOpenIe(id);
                    }}
                    className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
                  >
                    Open IE Standards
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const id = viewingOrder.id;
                      setViewingOrder(null);
                      onQuickAssignLine(id);
                    }}
                    className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100"
                  >
                    Assign Line (Gantt)
                  </button>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => openEditModal(viewingOrder)}
                      className="rounded-xl bg-[#0D7C86] px-4 py-2 text-xs font-bold text-white hover:bg-[#09646D]"
                    >
                      Edit Order
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Create / Edit Order Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4 backdrop-blur-xs"
          onClick={() => {
            setShowModal(false);
            setEditingOrder(null);
          }}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              {editingOrder ? `Edit Order — ${editingOrder.style_id}` : 'Create New Order / Style'}
            </h3>
            <p className="text-xs text-slate-500">
              {editingOrder
                ? 'Update PO details, quantity, complexity tier, ex-factory date, or status. SMV is managed inside IE Standards & OB.'
                : `Automatically creates a DRAFT IE Standard with Peak Plan Efficiency (${peakPlanEffByTier(complexity, initialSmv)}%) by complexity tier (Basic 65% / Semi-Critical 55% / Critical 50%).`}
            </p>
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <label className="block">
                <span className="font-semibold text-slate-700">Buyer</span>
                <input
                  required
                  value={buyer}
                  onChange={(e) => setBuyer(e.target.value)}
                  placeholder="e.g. H&M Studio"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Style ID</span>
                <input
                  required
                  value={styleId}
                  onChange={(e) => setStyleId(e.target.value)}
                  placeholder="e.g. ST-1055"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">PO Number</span>
                <input
                  required
                  value={poNo}
                  onChange={(e) => setPoNo(e.target.value)}
                  placeholder="e.g. PO-7810"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Item Category</span>
                <input
                  required
                  value={itemCategory}
                  onChange={(e) => setItemCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Commodity</span>
                <select
                  value={commodity}
                  onChange={(e) => setCommodity(e.target.value as 'WOVEN' | 'KNIT')}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                >
                  <option value="WOVEN">Woven</option>
                  <option value="KNIT">Knit</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Product Complexity</span>
                <select
                  value={complexity}
                  onChange={(e) => setComplexity(e.target.value as StyleComplexity)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                >
                  <option value="BASIC">Basic (5-Pkt / Tee)</option>
                  <option value="SEMI_CRITICAL">Semi-Critical (Shirt / Boys Pant)</option>
                  <option value="CRITICAL">Critical (Cargo / Jacket)</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Order Qty (pcs)</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              {editingOrder ? (
                <label className="block">
                  <span className="font-semibold text-slate-700">Status</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as OrderStyle['status'])}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                  >
                    {ORDER_STATUS_OPTIONS.map((st) => {
                      const editAlloc = getOrderAllocationSummary(
                        editingOrder.id,
                        editingOrder.qty,
                        data.plans,
                        data.lines,
                        data.production,
                      );
                      const editShippedQty = sumOrderShippedQty(editingOrder.id, data.wipLogs);
                      const runningBlocked =
                        st === 'Running' &&
                        !(editAlloc.allocatedQty > 0 && editAlloc.producedQty > 0);
                      const completedBlocked =
                        st === 'Completed' && !canOrderBeCompleted(qty, editShippedQty);
                      return (
                        <option key={st} value={st} disabled={runningBlocked || completedBlocked}>
                          {completedBlocked
                            ? 'Completed (needs shipment)'
                            : runningBlocked
                              ? 'Running (needs line + output)'
                              : st}
                        </option>
                      );
                    })}
                  </select>
                </label>
              ) : (
                <label className="block">
                  <span className="font-semibold text-slate-700">Initial Est. SMV (min)</span>
                  <input
                    type="number"
                    step="0.1"
                    min={1}
                    required
                    value={initialSmv}
                    onChange={(e) => setInitialSmv(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                  />
                </label>
              )}
              <label className="block">
                <span className="font-semibold text-slate-700">Colors</span>
                <input
                  value={colors}
                  onChange={(e) => setColors(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Ex-Factory Date</span>
                <input
                  type="date"
                  required
                  value={exFactory}
                  onChange={(e) => setExFactory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>

              {commodity === 'KNIT' && (
                <>
                  <label className="block">
                    <span className="font-semibold text-slate-700">GSM</span>
                    <input
                      type="number"
                      min={50}
                      value={gsm}
                      onChange={(e) => setGsm(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">Dia (inches, marker width)</span>
                    <input
                      type="number"
                      min={10}
                      value={dia}
                      onChange={(e) => setDia(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">Body Area (m²/pc)</span>
                    <input
                      type="number"
                      step="0.01"
                      value={bodyArea}
                      onChange={(e) => setBodyArea(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">Fabric Loss %</span>
                    <input
                      type="number"
                      step="0.5"
                      value={lossPct}
                      onChange={(e) => setLossPct(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                    />
                  </label>
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-2.5 text-[11px] text-indigo-900 sm:col-span-2">
                    Knit Fabric Required (excluding Dia):{' '}
                    <strong>{fmtNum(knitFabricKg(bodyArea, gsm, qty, lossPct), 1)} kg</strong>
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setEditingOrder(null);
                }}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#0D7C86] px-4 py-2 text-xs font-bold text-white hover:bg-[#09646D]"
              >
                {editingOrder ? 'Save Changes' : 'Save Order (Draft SMV)'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
