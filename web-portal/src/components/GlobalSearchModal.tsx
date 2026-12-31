import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Factory,
  FileBarChart2,
  GanttChartSquare,
  GitCommitHorizontal,
  LayoutDashboard,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  Tv,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { isAdminRole, type ErpDataset, type UserRole, type WebRoute } from '../types/erp';

interface Props {
  open: boolean;
  onClose: () => void;
  data: ErpDataset;
  role: UserRole;
  onNavigate: (route: WebRoute) => void;
  onOpenImport?: () => void;
}

interface QuickItem {
  id: string;
  group: 'Pages' | 'Orders & POs' | 'Sewing Lines' | 'Quick Actions';
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
  onSelect: () => void;
}

const ROUTE_LIST: Array<{ id: WebRoute; title: string; subtitle: string; icon: React.FC<{ className?: string }>; adminOnly?: boolean }> = [
  { id: 'dashboard', title: 'Executive Dashboard', subtitle: 'Factory KPIs, efficiency & alerts', icon: LayoutDashboard },
  { id: 'andon', title: 'Floor Andon TV', subtitle: 'Live fullscreen factory floor board', icon: Tv },
  { id: 'orders', title: 'Orders & Styles', subtitle: 'Buyer POs, ex-factory & status', icon: ClipboardList },
  { id: 'capacity', title: 'Capacity & Booking', subtitle: 'Monthly floor hours & utilization', icon: Calculator },
  { id: 'loading', title: 'Line Loading Gantt', subtitle: 'Assign styles to lines & ramp-up', icon: GanttChartSquare },
  { id: 'ie', title: 'IE Standards & OB', subtitle: 'SMV, operation bulletin & line balancing', icon: SlidersHorizontal },
  { id: 'sops', title: 'T&A, Risk & Samples', subtitle: 'Pre-production gates & milestones', icon: ShieldAlert },
  { id: 'floor', title: 'Floor Operations', subtitle: 'Hourly & daily production entry', icon: Factory },
  { id: 'catchup', title: 'Plan vs Actual Board', subtitle: 'Variance & catch-up daily targets', icon: Target },
  { id: 'wip', title: 'WIP & Color/Size', subtitle: 'Cutting to shipment pipeline & matrix', icon: GitCommitHorizontal },
  { id: 'quality', title: 'Quality Control', subtitle: 'DHU, RFT & top defect pareto', icon: CheckCircle2 },
  { id: 'machines', title: 'Machine & Folder Pool', subtitle: 'Machine inventory & shortfall check', icon: Wrench },
  { id: 'reports', title: 'Reports & KPIs', subtitle: 'Printable PDF & CSV exports', icon: FileBarChart2 },
  { id: 'master', title: 'Master Data & Users', subtitle: 'Lines, shifts, holidays & user access', icon: Settings },
  { id: 'audit', title: 'Audit Log', subtitle: 'Immutable activity trail', icon: ShieldCheck, adminOnly: true },
];

export const GlobalSearchModal: React.FC<Props> = ({
  open,
  onClose,
  data,
  role,
  onNavigate,
  onOpenImport,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const items = useMemo<QuickItem[]>(() => {
    const q = query.trim().toLowerCase();
    const result: QuickItem[] = [];

    // Quick Actions
    const actions: QuickItem[] = [
      {
        id: 'act-floor',
        group: 'Quick Actions',
        title: 'Log Today’s Production Output',
        subtitle: 'Jump to Floor Operations entry',
        icon: Factory,
        onSelect: () => { onNavigate('floor'); onClose(); },
      },
      {
        id: 'act-andon',
        group: 'Quick Actions',
        title: 'Launch Floor Andon TV Board',
        subtitle: 'Fullscreen live shop-floor screen',
        icon: Tv,
        onSelect: () => { onNavigate('andon'); onClose(); },
      },
    ];
    if (onOpenImport && (isAdminRole(role) || role === 'planner' || role === 'ie')) {
      actions.push({
        id: 'act-import',
        group: 'Quick Actions',
        title: 'Import Excel / CSV Data',
        subtitle: 'Upload Orders, OB, Color/Size or Machines',
        icon: Upload,
        onSelect: () => { onClose(); onOpenImport(); },
      });
    }
    actions
      .filter((a) => !q || a.title.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q))
      .forEach((a) => result.push(a));

    // Orders & Styles
    data.orders
      .filter((o) =>
        !q
          ? false
          : o.style_id.toLowerCase().includes(q) ||
            o.po_no.toLowerCase().includes(q) ||
            o.buyer.toLowerCase().includes(q) ||
            o.item_category.toLowerCase().includes(q),
      )
      .slice(0, 6)
      .forEach((o) => {
        result.push({
          id: `ord-${o.id}`,
          group: 'Orders & POs',
          title: `${o.style_id} · ${o.po_no}`,
          subtitle: `${o.buyer} · ${o.qty.toLocaleString()} pcs · Ex ${o.ex_factory} (${o.status})`,
          icon: ClipboardList,
          onSelect: () => { onNavigate('orders'); onClose(); },
        });
      });

    // Sewing Lines
    data.lines
      .filter((l) => (q ? `line ${l.code}`.toLowerCase().includes(q) || l.code.toLowerCase().includes(q) : false))
      .slice(0, 5)
      .forEach((l) => {
        result.push({
          id: `line-${l.id}`,
          group: 'Sewing Lines',
          title: `Line ${l.code}`,
          subtitle: `${l.std_operators} operators + ${l.std_helpers} helpers · ${l.machines} machines`,
          icon: Factory,
          onSelect: () => { onNavigate('floor'); onClose(); },
        });
      });

    // Pages
    ROUTE_LIST
      .filter((r) => !r.adminOnly || isAdminRole(role))
      .filter((r) => !q || r.title.toLowerCase().includes(q) || r.subtitle.toLowerCase().includes(q))
      .forEach((r) => {
        result.push({
          id: `route-${r.id}`,
          group: 'Pages',
          title: r.title,
          subtitle: r.subtitle,
          icon: r.icon,
          onSelect: () => { onNavigate(r.id); onClose(); },
        });
      });

    return result;
  }, [query, data.orders, data.lines, role, onNavigate, onClose, onOpenImport]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
      } else if (e.key === 'Enter' && items[selectedIndex]) {
        e.preventDefault();
        items[selectedIndex].onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, items, selectedIndex, onClose]);

  if (!open) return null;

  const groups: QuickItem['group'][] = ['Orders & POs', 'Sewing Lines', 'Quick Actions', 'Pages'];

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 px-4 pt-16 backdrop-blur-[2px] sm:pt-24"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Style ID, PO number, Line, or jump to any page..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            onClick={onClose}
            aria-label="Close search"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No matching styles, lines, or pages for “{query}”.
            </div>
          ) : (
            groups.map((grp) => {
              const groupItems = items.filter((i) => i.group === grp);
              if (groupItems.length === 0) return null;
              return (
                <div key={grp} className="mb-2 last:mb-0">
                  <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {grp}
                  </div>
                  <div className="space-y-0.5">
                    {groupItems.map((item) => {
                      const idx = items.indexOf(item);
                      const active = idx === selectedIndex;
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          onMouseEnter={() => setSelectedIndex(idx)}
                          onClick={item.onSelect}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                            active ? 'bg-teal-50 text-teal-950' : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${
                                active ? 'bg-[#087F8C] text-white' : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold">{item.title}</div>
                              <div className="truncate text-[11px] text-slate-500">{item.subtitle}</div>
                            </div>
                          </div>
                          <ArrowRight className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#087F8C]' : 'text-slate-300'}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-400">
          <span>Use ↑ ↓ to navigate · Enter to open</span>
          <span>ESC to close</span>
        </div>
      </div>
    </div>
  );
};
