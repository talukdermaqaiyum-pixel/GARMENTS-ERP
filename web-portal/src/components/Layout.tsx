import React, { useState } from 'react';
import {
  LayoutDashboard,
  GanttChartSquare,
  SlidersHorizontal,
  FileBarChart2,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  Database,
} from 'lucide-react';
import type { Profile, WebRoute } from '../types/erp';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { StatusBadge } from './StatusBadge';

interface LayoutProps {
  profile: Profile;
  activeRoute: WebRoute;
  onNavigate: (route: WebRoute) => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: WebRoute; label: string; icon: React.FC<{ className?: string }>; adminOnly?: boolean }> = [
  { id: 'dashboard', label: 'Executive Dashboard', icon: LayoutDashboard },
  { id: 'loading', label: 'Line Loading Gantt', icon: GanttChartSquare },
  { id: 'ie', label: 'IE Standards & OB', icon: SlidersHorizontal },
  { id: 'reports', label: 'Daily Prod. & Quality', icon: FileBarChart2 },
  { id: 'audit', label: 'Audit Log (Immutable)', icon: ShieldCheck, adminOnly: true },
];

export const Layout: React.FC<LayoutProps> = ({ profile, activeRoute, onNavigate, onSignOut, children }) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || profile.role === 'admin');
  const currentTitle = NAV_ITEMS.find((i) => i.id === activeRoute)?.label ?? 'Dashboard';

  const SidebarContent = (
    <div className="flex h-full flex-col bg-[#162238] text-slate-200">
      <div className="flex items-center gap-3 border-b border-white/10 px-5 py-5">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-teal-700 text-lg font-extrabold text-white shadow">
          M
        </div>
        <div>
          <div className="text-sm font-bold tracking-wide text-white">GARMENTS MES</div>
          <div className="text-[10px] tracking-[0.12em] text-slate-400">PLANNING &amp; IE ERP</div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-5">
        <div className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
          Workspace
        </div>
        <nav className="space-y-1">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onNavigate(item.id);
                  setMobileOpen(false);
                }}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-[13px] font-semibold transition ${
                  active
                    ? 'bg-gradient-to-r from-[#087F8C] to-[#0E687A] text-white shadow-md'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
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
            className="grid h-10 w-10 place-items-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F8FAFC]">
      {/* Desktop permanent #162238 sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{SidebarContent}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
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

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 lg:px-8">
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

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-1.5 sm:flex">
              <Database className="h-3.5 w-3.5 text-slate-400" />
              <StatusBadge
                label={isSupabaseConfigured ? 'Supabase Live' : 'Local Preview Schema'}
                tone={isSupabaseConfigured ? 'success' : 'warning'}
              />
            </div>
            <StatusBadge label={`Role: ${profile.role.toUpperCase()}`} tone="info" />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1500px] flex-1 p-4 lg:p-7">{children}</main>
      </div>
    </div>
  );
};
