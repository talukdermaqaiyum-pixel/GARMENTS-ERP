import React, { useEffect, useMemo, useState } from 'react';
import {
  Home,
  ClipboardList,
  CalendarRange,
  GanttChartSquare,
  SlidersHorizontal,
  ShieldAlert,
  Factory,
  Tv,
  LineChart,
  Target,
  Wrench,
  ShieldCheck,
  BarChart3,
  Settings,
  FileCheck2,
  LogOut,
  Menu,
  X,
  Search,
  Bell,
  HelpCircle,
  ChevronRight,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { isAdminRole, type ErpDataset, type Profile, type WebRoute } from '../types/erp';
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

type NavSection =
  | 'OVERVIEW'
  | 'PRE-PRODUCTION & PLANNING'
  | 'FLOOR & EXECUTION'
  | 'MONITORING & ANALYTICS'
  | 'ADMINISTRATION';

interface NavItem {
  id: WebRoute;
  label: string;
  icon: React.FC<{ className?: string }>;
  section: NavSection;
  adminOnly?: boolean;
  liveDot?: boolean;
}

const NAV_SECTIONS: NavSection[] = [
  'OVERVIEW',
  'PRE-PRODUCTION & PLANNING',
  'FLOOR & EXECUTION',
  'MONITORING & ANALYTICS',
  'ADMINISTRATION',
];

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Executive Dashboard', icon: Home, section: 'OVERVIEW' },

  // Steps 1–4: Pre-Production & Planning sequence
  { id: 'orders', label: 'Orders & Styles', icon: ClipboardList, section: 'PRE-PRODUCTION & PLANNING' },
  { id: 'ie', label: 'IE Standards & OB', icon: SlidersHorizontal, section: 'PRE-PRODUCTION & PLANNING' },
  { id: 'machines', label: 'Machine & Folder Pool', icon: Wrench, section: 'PRE-PRODUCTION & PLANNING' },
  { id: 'sops', label: 'Risk, T&A & Samples', icon: ShieldAlert, section: 'PRE-PRODUCTION & PLANNING' },
  { id: 'capacity', label: 'Capacity & Booking', icon: CalendarRange, section: 'PRE-PRODUCTION & PLANNING' },
  { id: 'loading', label: 'Line Loading Gantt', icon: GanttChartSquare, section: 'PRE-PRODUCTION & PLANNING' },

  // Steps 5–8: Floor Execution (Line Input -> Sewing -> QC -> Finishing/Packing/Shipment)
  { id: 'wip', label: 'WIP & Color/Size', icon: Target, section: 'FLOOR & EXECUTION' },
  { id: 'floor', label: 'Floor Operations', icon: Factory, section: 'FLOOR & EXECUTION' },
  { id: 'quality', label: 'Quality Control', icon: ShieldCheck, section: 'FLOOR & EXECUTION' },

  // Step 9: Live Monitoring & Analytics
  { id: 'andon', label: 'Floor Andon TV', icon: Tv, section: 'MONITORING & ANALYTICS', liveDot: true },
  { id: 'catchup', label: 'Plan vs Actual Board', icon: LineChart, section: 'MONITORING & ANALYTICS' },
  { id: 'reports', label: 'Reports & KPIs', icon: BarChart3, section: 'MONITORING & ANALYTICS' },

  // Step 0: One-time Factory Setup & Audit
  { id: 'master', label: 'Master Data & SOPs', icon: Settings, section: 'ADMINISTRATION' },
  { id: 'audit', label: 'Audit Log (Immutable)', icon: FileCheck2, section: 'ADMINISTRATION', adminOnly: true },
];

/** Crisp vector sewing machine brand icon matching mockup */
const SewingMachineLogoIcon: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <rect x="4" y="20" width="20" height="3.2" rx="1.4" fill="currentColor" />
    <path
      d="M7.5 19.5V14.5C7.5 13.4 8.4 12.5 9.5 12.5H16.5V9.5C16.5 8.1 17.6 7 19 7H20.8C21.7 7 22.5 7.8 22.5 8.7V19.5"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M10.2 12.5V16.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <circle cx="20.2" cy="11.2" r="1.4" fill="currentColor" />
    <path d="M14.5 6.8V9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <rect x="12.6" y="4.8" width="3.8" height="2.2" rx="0.9" fill="currentColor" />
  </svg>
);

export const Layout: React.FC<LayoutProps> = ({
  profile,
  data,
  activeRoute,
  onNavigate,
  onSignOut,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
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
      // ignore storage errors
    }
  }, [collapsed]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
        setHelpOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdminRole(profile.role));
  const currentItem = NAV_ITEMS.find((i) => i.id === activeRoute);

  const alertCount = useMemo(() => {
    const draftSmv = data.standards.filter((s) => s.status === 'DRAFT').length;
    const overbooked = data.plans.filter((p) => p.utilization_pct > 100).length;
    const riskCount = data.riskAnalysis.filter(
      (r) =>
        r.pattern_status === 'RISK' ||
        r.sample_status === 'RISK' ||
        r.fabrics_status === 'RISK' ||
        r.accessories_status === 'RISK' ||
        r.machines_folders_status === 'RISK' ||
        r.special_ops_status === 'RISK' ||
        r.emb_print_status === 'RISK',
    ).length;
    return (draftSmv > 0 ? 1 : 0) + overbooked + (riskCount > 0 ? 1 : 0);
  }, [data.standards, data.plans, data.riskAnalysis]);

  const needsFactorySetup = useMemo(() => {
    if (!isAdminRole(profile.role)) return false;
    const activeLines = data.lines.filter((l) => l.active).length;
    const activeShifts = data.shifts.filter((s) => s.active).length;
    return activeLines === 0 || activeShifts === 0;
  }, [profile.role, data.lines, data.shifts]);

  const userInitial = (profile.full_name || profile.email || 'M').trim().charAt(0).toUpperCase();
  const rolePretty =
    profile.role === 'super_admin'
      ? 'Owner · Super Admin'
      : profile.role.charAt(0).toUpperCase() + profile.role.slice(1);

  const renderSection = (title: string, items: NavItem[], isCollapsed: boolean) => (
    <div key={title} className="mb-3">
      {!isCollapsed ? (
        <div className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400/75">
          {title}
        </div>
      ) : (
        <div className="mx-auto my-2 h-px w-8 bg-white/10" />
      )}
      <div className="space-y-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeRoute === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                onNavigate(item.id);
                setMobileOpen(false);
              }}
              title={isCollapsed ? item.label : undefined}
              className={`group flex min-h-[38px] w-full items-center rounded-xl text-[13px] font-medium transition-all ${
                isCollapsed ? 'justify-center px-2' : 'gap-3 px-3 py-2'
              } ${
                active
                  ? 'bg-[#0D8A8C] font-semibold text-white shadow-[0_4px_14px_-2px_rgba(13,138,140,0.55)]'
                  : 'text-slate-300/90 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Icon
                className={`h-[17px] w-[17px] shrink-0 transition-colors ${
                  active ? 'text-white' : 'text-slate-400 group-hover:text-teal-300'
                }`}
              />
              {!isCollapsed && (
                <>
                  <span className="flex-1 truncate text-left">{item.label}</span>
                  {item.liveDot && (
                    <span
                      className={`h-2 w-2 rounded-full ${
                        active ? 'bg-emerald-200' : 'bg-emerald-400'
                      }`}
                    />
                  )}
                  {item.id === 'master' && needsFactorySetup && (
                    <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-300">
                      Setup
                    </span>
                  )}
                </>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  const sidebarContent = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col bg-[#0E1B2E] text-white select-none">
      {/* Brand Header */}
      <div
        className={`flex items-center border-b border-white/[0.07] py-4 ${
          isCollapsed ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <button
          onClick={() => onNavigate('dashboard')}
          className="flex items-center gap-3 text-left"
          title="Garments MES Home"
        >
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#12A3A5] to-[#0B7678] text-white shadow-md shadow-teal-950/40">
            <SewingMachineLogoIcon className="h-6 w-6" />
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <div className="truncate text-[14px] font-extrabold tracking-wide text-white">
                GARMENTS MES
              </div>
              <div className="truncate text-[10px] font-semibold tracking-[0.09em] text-slate-400">
                PLANNING &amp; IE ERP
              </div>
            </div>
          )}
        </button>

        {!isCollapsed && (
          <button
            onClick={() => setCollapsed(true)}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
            className="hidden h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white lg:inline-flex"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {isCollapsed && (
        <div className="hidden justify-center pt-2 lg:flex">
          <button
            onClick={() => setCollapsed(false)}
            title="Expand sidebar"
            aria-label="Expand sidebar"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="sidebar-scroll flex-1 overflow-y-auto px-3 py-4">
        {NAV_SECTIONS.map((section) => {
          const sectionItems = visibleItems.filter((i) => i.section === section);
          return sectionItems.length > 0 ? renderSection(section, sectionItems, isCollapsed) : null;
        })}
      </nav>

      {/* Bottom Profile Footer */}
      <div className="border-t border-white/[0.08] p-3">
        <div
          className={`flex items-center rounded-xl p-1.5 transition hover:bg-white/[0.05] ${
            isCollapsed ? 'justify-center' : 'justify-between gap-2.5'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#14B8A6] to-[#0D8A8C] text-xs font-extrabold text-white shadow-inner">
              {userInitial}
            </div>
            {!isCollapsed && (
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-white">{profile.full_name}</div>
                <div className="truncate text-[10px] text-slate-400">
                  {rolePretty} · Planning &amp; IE
                </div>
              </div>
            )}
          </div>
          {!isCollapsed && (
            <button
              onClick={onSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden shrink-0 transition-all duration-200 lg:sticky lg:top-0 lg:block lg:h-screen ${
          collapsed ? 'w-[74px]' : 'w-60'
        }`}
      >
        {sidebarContent(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[84vw] max-w-[290px] shadow-2xl">{sidebarContent(false)}</div>
          <button
            type="button"
            aria-label="Close menu"
            className="flex-1 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Click-outside overlay for header popovers */}
      {(helpOpen || userMenuOpen) && (
        <button
          type="button"
          aria-label="Close menu"
          className="no-print fixed inset-0 z-20 cursor-default bg-transparent"
          onClick={() => {
            setHelpOpen(false);
            setUserMenuOpen(false);
          }}
        />
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Translucent Header Bar matching Mockup */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2.5 border-b border-slate-200/75 bg-[#E3EEF9]/90 px-3 backdrop-blur-md sm:gap-3 sm:px-4 lg:px-7">
          {/* Left: Mobile Menu + Breadcrumb */}
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-label="Toggle navigation"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white/85 text-slate-700 shadow-2xs transition hover:bg-white lg:hidden"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="flex min-w-0 items-center gap-1.5 text-sm">
              <span className="hidden text-slate-500 sm:inline">Workspace /</span>
              <h1 className="truncate text-[14px] font-bold text-slate-900 sm:text-sm">
                {currentItem?.label ?? 'Executive Dashboard'}
              </h1>
            </div>
          </div>

          {/* Right: Search Input Pill + Bell + Help + User Avatar */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search orders, styles, lines"
              className="inline-flex h-10 w-10 items-center justify-center gap-2.5 rounded-xl border border-slate-200/90 bg-white/90 text-xs text-slate-500 shadow-2xs transition hover:border-teal-300 hover:bg-white sm:h-9 sm:w-64 sm:justify-start sm:px-3 md:w-72"
            >
              <Search className="h-4 w-4 shrink-0 text-slate-600 sm:h-3.5 sm:w-3.5 sm:text-slate-500" />
              <span className="hidden flex-1 truncate text-left text-slate-500 sm:inline">
                Search order, style, line...
              </span>
              <span className="hidden text-[11px] font-medium text-slate-400 md:inline">
                (Ctrl + K)
              </span>
            </button>

            {/* Notification Bell */}
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              title={alertCount > 0 ? `${alertCount} active operational alert(s)` : 'No active alerts'}
              aria-label="Operational alerts"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-full text-slate-700 transition hover:bg-white/80 sm:h-9 sm:w-9"
            >
              <Bell className="h-[19px] w-[19px]" />
              {alertCount > 0 && (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[#E3EEF9] sm:right-1.5 sm:top-1.5" />
              )}
            </button>

            {/* Help Button */}
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => {
                  setHelpOpen((v) => !v);
                  setUserMenuOpen(false);
                }}
                title="Quick shortcuts & SOP help"
                aria-label="Help"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-700 transition hover:bg-white/80"
              >
                <HelpCircle className="h-[19px] w-[19px]" />
              </button>
              {helpOpen && (
                <div className="absolute right-0 z-40 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs shadow-xl">
                  <div className="font-bold text-slate-900">Quick Tips</div>
                  <ul className="mt-2 space-y-1.5 text-slate-600">
                    <li>• Press <strong>Ctrl + K</strong> to jump to any order, line, or page.</li>
                    <li>• Open <strong>Floor Andon TV</strong> for full-screen factory display.</li>
                    <li>• Use <strong>Floor Operations → Daily Bulk</strong> for fast end-of-day entry.</li>
                  </ul>
                  <button
                    type="button"
                    onClick={() => {
                      setHelpOpen(false);
                      onNavigate('master');
                    }}
                    className="mt-3 w-full rounded-lg bg-slate-100 py-2 font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    Open Master Data &amp; SOPs
                  </button>
                </div>
              )}
            </div>

            {/* Avatar Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen((v) => !v);
                  setHelpOpen(false);
                }}
                aria-label="Account menu"
                className="inline-flex h-10 items-center gap-1 rounded-full px-1 transition hover:bg-white/70 sm:h-9"
              >
                <span className="grid h-8 w-8 place-items-center rounded-full bg-[#0F4C5C] text-xs font-extrabold text-white shadow-2xs">
                  {userInitial}
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 text-slate-600 sm:block" />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 z-40 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-2 text-xs shadow-xl">
                  <div className="border-b border-slate-100 px-3 py-2">
                    <div className="font-bold text-slate-900">{profile.full_name}</div>
                    <div className="truncate text-[11px] text-slate-500">{profile.email}</div>
                    <span className="mt-1.5 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700">
                      Role: {profile.role}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onNavigate('master');
                    }}
                    className="mt-1 flex min-h-[38px] w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Settings className="h-3.5 w-3.5 text-slate-400" /> Settings &amp; Users
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onSignOut();
                    }}
                    className="flex min-h-[38px] w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-semibold text-red-600 hover:bg-red-50"
                  >
                    <LogOut className="h-3.5 w-3.5" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 pb-24 pt-4 sm:px-5 lg:px-7 lg:py-5 print:max-w-none print:p-0">
          {children}
        </main>
      </div>

      {/* Responsive Mobile & Tablet Bottom Quick-Navigation Bar */}
      <nav
        aria-label="Quick navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 px-2 pt-1.5 shadow-[0_-6px_24px_-8px_rgba(15,23,42,0.12)] backdrop-blur-md lg:hidden"
        style={{ paddingBottom: 'max(0.45rem, env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
          {[
            { id: 'dashboard' as WebRoute, label: 'Home', icon: Home },
            { id: 'orders' as WebRoute, label: 'Orders', icon: ClipboardList },
            { id: 'loading' as WebRoute, label: 'Gantt', icon: GanttChartSquare },
            { id: 'floor' as WebRoute, label: 'Floor', icon: Factory },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeRoute === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onNavigate(tab.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-bold transition ${
                  active
                    ? 'bg-teal-50 text-[#0D8A8C]'
                    : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                }`}
              >
                <Icon className={`h-[18px] w-[18px] ${active ? 'text-[#0D8A8C]' : 'text-slate-400'}`} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-bold transition ${
              !['dashboard', 'orders', 'loading', 'floor'].includes(activeRoute)
                ? 'bg-teal-50 text-[#0D8A8C]'
                : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
            }`}
          >
            <Menu className="h-[18px] w-[18px]" />
            <span>More</span>
          </button>
        </div>
      </nav>

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        data={data}
        role={profile.role}
        onNavigate={onNavigate}
      />
    </div>
  );
};
