import React, { useState } from 'react';
import {
  LayoutDashboard,
  ClipboardList,
  Calculator,
  GanttChartSquare,
  SlidersHorizontal,
  ShieldAlert,
  Factory,
  CheckCircle2,
  FileBarChart2,
  Settings,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  Database,
  Target,
  GitCommitHorizontal,
  Wrench,
  Upload,
  Tv,
} from 'lucide-react';
import type { Profile, WebRoute } from '../types/erp';
import { isSupabaseConfigured, supabaseConfigDiagnostic } from '../lib/supabaseClient';
import { StatusBadge } from './StatusBadge';

interface LayoutProps {
  profile: Profile;
  activeRoute: WebRoute;
  onNavigate: (route: WebRoute) => void;
  onSignOut: () => void;
  onOpenImport?: () => void;
  children: React.ReactNode;
}

interface NavItem {
  id: WebRoute;
  label: string;
  icon: React.FC<{ className?: string }>;
  section: 'workspace' | 'admin';
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Executive Dashboard', icon: LayoutDashboard, section: 'workspace' },
  { id: 'orders', label: 'Orders & Styles', icon: ClipboardList, section: 'workspace' },
  { id: 'capacity', label: 'Capacity & Booking', icon: Calculator, section: 'workspace' },
  { id: 'loading', label: 'Line Loading Gantt', icon: GanttChartSquare, section: 'workspace' },
  { id: 'ie', label: 'IE Standards & OB', icon: SlidersHorizontal, section: 'workspace' },
  { id: 'sops', label: 'T&A, Risk & Samples', icon: ShieldAlert, section: 'workspace' },
  { id: 'floor', label: 'Floor Operations', icon: Factory, section: 'workspace' },
  { id: 'andon', label: 'Floor Andon TV', icon: Tv, section: 'workspace' },
  { id: 'catchup', label: 'Plan vs Actual Board', icon: Target, section: 'workspace' },
  { id: 'wip', label: 'WIP & Color/Size', icon: GitCommitHorizontal, section: 'workspace' },
  { id: 'machines', label: 'Machine & Folder Pool', icon: Wrench, section: 'workspace' },
  { id: 'quality', label: 'Quality Control', icon: CheckCircle2, section: 'workspace' },
  { id: 'reports', label: 'Reports & KPIs', icon: FileBarChart2, section: 'workspace' },
  { id: 'master', label: 'Master Data & SOPs', icon: Settings, section: 'admin' },
  { id: 'audit', label: 'Audit Log (Immutable)', icon: ShieldCheck, section: 'admin', adminOnly: true },
];

export const Layout: React.FC<LayoutProps> = ({
  profile,
  activeRoute,
  onNavigate,
  onSignOut,
  onOpenImport,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || profile.role === 'admin');
  const workspaceItems = visibleItems.filter((i) => i.section === 'workspace');
  const adminItems = visibleItems.filter((i) => i.section === 'admin');
  const currentTitle = NAV_ITEMS.find((i) => i.id === activeRoute)?.label ?? 'Dashboard';

  const renderNavBtn = (item: NavItem) => {
    const Icon = item.icon;
    const active = activeRoute === item.id;
    return (
      <button
        key={item.id}
        onClick={() => {
          onNavigate(item.id);
          setMobileOpen(false);
        }}
        className={`flex min-h-[40px] w-full items-center gap-3 rounded-lg px-3 text-left text-[13px] font-semibold transition ${
          active
            ? 'bg-gradient-to-r from-[#087F8C] to-[#0E687A] text-white shadow-md'
            : 'text-slate-300 hover:bg-white/10 hover:text-white'
        }`}
      >
        <Icon className="h-4 w-4 shrink-0" />
        <span className="truncate">{item.label}</span>
      </button>
    );
  };

  const SidebarContent = (
    <div className="flex h-full flex-col bg-[#162238] text-slate-200">
      <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-teal-700 text-lg font-extrabold text-white shadow">
          M
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-bold tracking-wide text-white">GARMENTS MES</div>
          <div className="truncate text-[10px] tracking-[0.12em] text-slate-400">PLANNING &amp; IE ERP</div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4">
        <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
          Workspace
        </div>
        <nav className="space-y-0.5">{workspaceItems.map(renderNavBtn)}</nav>

        <div className="mt-5 px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
          Administration
        </div>
        <nav className="space-y-0.5">{adminItems.map(renderNavBtn)}</nav>
      </div>

      <div className="border-t border-white/10 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-white">{profile.full_name}</div>
            <div className="truncate text-[11px] text-slate-400">{profile.email}</div>
          </div>
          <button
            onClick={onSignOut}
            title="Sign out"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  const canImport = profile.role === 'admin' || profile.role === 'planner' || profile.role === 'ie';

  return (
    <div className="flex min-h-screen bg-[#F8FAFC]">
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{SidebarContent}</aside>

      {mobileOpen && (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          <div className="w-64">{SidebarContent}</div>
          <button
            aria-label="Close menu"
            className="flex-1 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
          >
            <X className="m-4 h-6 w-6 text-white" />
          </button>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64 print:pl-0">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="grid h-10 w-10 place-items-center rounded-lg bg-slate-100 text-slate-700 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <div className="text-[11px] font-medium text-slate-500">Workspace /</div>
              <h1 className="text-sm font-bold text-slate-900">{currentTitle}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {canImport && onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-bold text-teal-800 hover:bg-teal-100"
              >
                <Upload className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Import Excel/CSV</span>
              </button>
            )}
            <div
              className="hidden items-center gap-1.5 sm:flex"
              title={supabaseConfigDiagnostic ?? 'Connected to live Supabase PostgreSQL'}
            >
              <Database className="h-3.5 w-3.5 text-slate-400" />
              <StatusBadge
                label={isSupabaseConfigured ? 'Supabase Live' : 'Local Preview Schema'}
                tone={isSupabaseConfigured ? 'success' : 'warning'}
              />
            </div>
            <StatusBadge label={`Role: ${profile.role.toUpperCase()}`} tone="info" />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1520px] flex-1 p-4 lg:p-7 print:max-w-none print:p-0">{children}</main>
      </div>
    </div>
  );
};
