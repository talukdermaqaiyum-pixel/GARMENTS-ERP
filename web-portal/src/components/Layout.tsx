import React, { useEffect, useState } from 'react';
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
  Target,
  GitCommitHorizontal,
  Wrench,
  Upload,
  Tv,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
} from 'lucide-react';
import type { ErpDataset, Profile, WebRoute } from '../types/erp';
import { isSupabaseConfigured, supabaseConfigDiagnostic } from '../lib/supabaseClient';
import { GlobalSearchModal } from './GlobalSearchModal';

interface LayoutProps {
  profile: Profile;
  data: ErpDataset;
  activeRoute: WebRoute;
  onNavigate: (route: WebRoute) => void;
  onSignOut: () => void;
  onOpenImport?: () => void;
  children: React.ReactNode;
}

type NavGroupId = 'overview' | 'planning' | 'production' | 'admin';

interface NavItem {
  id: WebRoute;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: NavGroupId;
  adminOnly?: boolean;
  liveDot?: boolean;
}

const NAV_GROUPS: Array<{ id: NavGroupId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'planning', label: 'Planning & IE' },
  { id: 'production', label: 'Floor & Quality' },
  { id: 'admin', label: 'Reports & Admin' },
];

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'overview' },
  { id: 'andon', label: 'Floor Andon TV', icon: Tv, group: 'overview', liveDot: true },

  { id: 'orders', label: 'Orders & Styles', icon: ClipboardList, group: 'planning' },
  { id: 'capacity', label: 'Capacity & Booking', icon: Calculator, group: 'planning' },
  { id: 'loading', label: 'Line Loading Gantt', icon: GanttChartSquare, group: 'planning' },
  { id: 'ie', label: 'IE Standards & OB', icon: SlidersHorizontal, group: 'planning' },
  { id: 'sops', label: 'T&A & Risk Gates', icon: ShieldAlert, group: 'planning' },

  { id: 'floor', label: 'Floor Operations', icon: Factory, group: 'production' },
  { id: 'catchup', label: 'Plan vs Actual', icon: Target, group: 'production' },
  { id: 'wip', label: 'WIP & Color/Size', icon: GitCommitHorizontal, group: 'production' },
  { id: 'quality', label: 'Quality Control', icon: CheckCircle2, group: 'production' },
  { id: 'machines', label: 'Machine Pool', icon: Wrench, group: 'production' },

  { id: 'reports', label: 'Reports & PDF', icon: FileBarChart2, group: 'admin' },
  { id: 'master', label: 'Master & Users', icon: Settings, group: 'admin' },
  { id: 'audit', label: 'Audit Log', icon: ShieldCheck, group: 'admin', adminOnly: true },
];

export const Layout: React.FC<LayoutProps> = ({
  profile,
  data,
  activeRoute,
  onNavigate,
  onSignOut,
  onOpenImport,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mes_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('mes_sidebar_collapsed', collapsed ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, [collapsed]);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || profile.role === 'admin');
  const currentItem = NAV_ITEMS.find((i) => i.id === activeRoute);
  const currentGroupLabel = NAV_GROUPS.find((g) => g.id === currentItem?.group)?.label ?? 'Workspace';
  const currentTitle = currentItem?.label ?? 'Dashboard';

  const canImport = profile.role === 'admin' || profile.role === 'planner' || profile.role === 'ie';
  const canLogFloor = profile.role === 'admin' || profile.role === 'supervisor';

  const renderNavBtn = (item: NavItem, isCompact: boolean) => {
    const Icon = item.icon;
    const active = activeRoute === item.id;
    return (
      <button
        key={item.id}
        title={isCompact ? item.label : undefined}
        onClick={() => {
          onNavigate(item.id);
          setMobileOpen(false);
        }}
        className={`group relative flex min-h-[38px] w-full items-center rounded-lg text-[13px] font-medium transition ${
          isCompact ? 'justify-center px-0' : 'gap-2.5 px-3 text-left'
        } ${
          active
            ? 'bg-gradient-to-r from-[#087F8C] to-[#0E687A] font-semibold text-white shadow-sm'
            : 'text-slate-300 hover:bg-white/8 hover:text-white'
        }`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-400 group-hover:text-white'}`} />
        {!isCompact && <span className="flex-1 truncate">{item.label}</span>}
        {!isCompact && item.liveDot && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Live
          </span>
        )}
      </button>
    );
  };

  const renderSidebar = (isCompact: boolean) => (
    <div className="flex h-full flex-col bg-[#121C2E] text-slate-200">
      {/* Brand Header */}
      <div
        className={`flex h-16 items-center border-b border-white/10 ${
          isCompact ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <button
          onClick={() => onNavigate('dashboard')}
          className="flex min-w-0 items-center gap-2.5 text-left"
          title="Garments MES Home"
        >
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-teal-700 text-base font-extrabold text-white shadow">
            M
          </div>
          {!isCompact && (
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-wide text-white">GARMENTS MES</div>
              <div className="truncate text-[10px] tracking-[0.12em] text-slate-400">FACTORY ERP</div>
            </div>
          )}
        </button>

        {!isCompact && (
          <button
            onClick={() => setCollapsed(true)}
            title="Collapse sidebar"
            className="hidden h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white lg:grid"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Grouped Navigation */}
      <div className="sidebar-scroll flex-1 overflow-y-auto px-2.5 py-3">
        {isCompact && (
          <button
            onClick={() => setCollapsed(false)}
            title="Expand sidebar"
            className="mb-3 hidden h-9 w-full place-items-center rounded-lg bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white lg:grid"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}

        <div className="space-y-4">
          {NAV_GROUPS.map((grp) => {
            const grpItems = visibleItems.filter((i) => i.group === grp.id);
            if (grpItems.length === 0) return null;
            return (
              <div key={grp.id}>
                {!isCompact ? (
                  <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">
                    {grp.label}
                  </div>
                ) : (
                  <div className="mx-2 mb-1.5 border-t border-white/10 first:hidden" />
                )}
                <nav className="space-y-0.5">{grpItems.map((item) => renderNavBtn(item, isCompact))}</nav>
              </div>
            );
          })}
        </div>
      </div>

      {/* User Footer */}
      <div className="border-t border-white/10 p-3">
        <div className={`flex items-center ${isCompact ? 'justify-center' : 'justify-between gap-2'}`}>
          {!isCompact && (
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-teal-600/30 text-xs font-bold text-teal-200">
                {(profile.full_name || profile.email || 'U').slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">{profile.full_name}</div>
                <div className="truncate text-[10px] uppercase tracking-wider text-slate-400">{profile.role}</div>
              </div>
            </div>
          )}
          <button
            onClick={onSignOut}
            title="Sign out"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F8FB]">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-30 hidden transition-all duration-200 lg:block ${
          collapsed ? 'w-[72px]' : 'w-60'
        }`}
      >
        {renderSidebar(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          <div className="w-64 shadow-2xl">{renderSidebar(false)}</div>
          <button
            aria-label="Close menu"
            className="flex-1 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          >
            <X className="m-4 h-6 w-6 text-white" />
          </button>
        </div>
      )}

      {/* Main Column */}
      <div
        className={`flex min-w-0 flex-1 flex-col transition-all duration-200 print:pl-0 ${
          collapsed ? 'lg:pl-[72px]' : 'lg:pl-60'
        }`}
      >
        {/* Clean Sticky Header */}
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur lg:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {currentGroupLabel}
              </div>
              <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">{currentTitle}</h1>
            </div>
          </div>

          {/* Center Search Trigger */}
          <button
            onClick={() => setSearchOpen(true)}
            className="hidden max-w-sm flex-1 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-500 transition hover:border-slate-300 hover:bg-white md:flex"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <span className="truncate">Search style, PO, line, or page...</span>
            </span>
            <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
              Ctrl K
            </kbd>
          </button>

          {/* Right Quick Actions & Live Pill */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSearchOpen(true)}
              aria-label="Search"
              className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 md:hidden"
            >
              <Search className="h-4 w-4" />
            </button>

            {canLogFloor && activeRoute !== 'floor' && (
              <button
                onClick={() => onNavigate('floor')}
                className="hidden min-h-[36px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-3 text-xs font-bold text-white shadow-sm hover:bg-[#06636D] sm:inline-flex"
              >
                <Plus className="h-3.5 w-3.5" /> Log Output
              </button>
            )}

            {canImport && onOpenImport && (
              <button
                onClick={onOpenImport}
                title="Import Excel or CSV"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5 text-teal-700" />
                <span className="hidden xl:inline">Import</span>
              </button>
            )}

            <div
              title={isSupabaseConfigured ? 'Connected to live Supabase PostgreSQL' : (supabaseConfigDiagnostic ?? 'Demo Mode')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                isSupabaseConfigured
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-700'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${isSupabaseConfigured ? 'bg-emerald-500' : 'bg-amber-500'}`}
              />
              <span className="hidden sm:inline">{isSupabaseConfigured ? 'Live' : 'Demo'}</span>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-7 print:max-w-none print:p-0">
          {children}
        </main>
      </div>

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        data={data}
        role={profile.role}
        onNavigate={onNavigate}
        onOpenImport={onOpenImport}
      />
    </div>
  );
};
