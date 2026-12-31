import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { isSuperAdminRole, type Profile, type SewingLine, type UserLineAssignment, type UserRole } from '../types/erp';
import { StatusBadge } from './StatusBadge';

interface Props {
  currentUserId: string;
  currentUserRole: UserRole;
  profiles: Profile[];
  lines: SewingLine[];
  userLines: UserLineAssignment[];
  onUpdateUserProfile: (userId: string, updates: { role?: UserRole; active?: boolean }) => Promise<void> | void;
  onToggleUserLine: (userId: string, lineId: string, assigned: boolean) => Promise<void> | void;
  onRefreshUsers?: () => Promise<void> | void;
}

const ALL_ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: 'super_admin', label: 'Owner (Super Admin)' },
  { value: 'admin', label: 'Admin (Factory Admin)' },
  { value: 'planner', label: 'Planner (Orders, Loading, WIP)' },
  { value: 'ie', label: 'IE (SMV, OB, Machines)' },
  { value: 'supervisor', label: 'Supervisor (Assigned Lines Floor)' },
  { value: 'qc', label: 'QC Inspector (Assigned Lines QC)' },
  { value: 'viewer', label: 'Viewer (Read-Only)' },
];

const STAFF_ROLE_OPTIONS: { value: UserRole; label: string }[] = ALL_ROLE_OPTIONS.filter(
  (opt) => opt.value !== 'super_admin' && opt.value !== 'admin',
);

const ROLE_LABEL_MAP: Record<UserRole, string> = ALL_ROLE_OPTIONS.reduce(
  (acc, item) => ({ ...acc, [item.value]: item.label }),
  {} as Record<UserRole, string>,
);

export const UserManagementPanel: React.FC<Props> = ({
  currentUserId,
  currentUserRole,
  profiles,
  lines,
  userLines,
  onUpdateUserProfile,
  onToggleUserLine,
  onRefreshUsers,
}) => {
  const isOwner = isSuperAdminRole(currentUserRole);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'ACTIVE'>('ALL');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const visibleProfiles = useMemo(
    () => (isOwner ? profiles : profiles.filter((p) => p.role !== 'super_admin')),
    [profiles, isOwner],
  );

  const pendingUsers = useMemo(() => visibleProfiles.filter((p) => !p.active), [visibleProfiles]);

  const assignedMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    userLines.forEach((ul) => {
      const set = map.get(ul.user_id) ?? new Set<string>();
      set.add(ul.line_id);
      map.set(ul.user_id, set);
    });
    return map;
  }, [userLines]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...visibleProfiles]
      .sort((a, b) => Number(a.active) - Number(b.active) || a.email.localeCompare(b.email))
      .filter((p) => {
        if (statusFilter === 'PENDING' && p.active) return false;
        if (statusFilter === 'ACTIVE' && !p.active) return false;
        if (!q) return true;
        return (
          p.email.toLowerCase().includes(q) ||
          p.full_name.toLowerCase().includes(q) ||
          p.role.toLowerCase().includes(q)
        );
      });
  }, [visibleProfiles, query, statusFilter]);

  const runUpdate = async (userId: string, updates: { role?: UserRole; active?: boolean }) => {
    setBusyUserId(userId);
    try {
      await onUpdateUserProfile(userId, updates);
    } finally {
      setBusyUserId(null);
    }
  };

  const runToggleLine = async (userId: string, lineId: string, currentlyAssigned: boolean) => {
    setBusyUserId(userId);
    try {
      await onToggleUserLine(userId, lineId, !currentlyAssigned);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRefresh = async () => {
    if (!onRefreshUsers) return;
    setRefreshing(true);
    try {
      await onRefreshUsers();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                User Approval, Roles &amp; Line Access Control
              </h3>
              <StatusBadge label={`${visibleProfiles.length} Users`} tone="info" />
              {pendingUsers.length > 0 && (
                <StatusBadge label={`${pendingUsers.length} Pending Approval`} tone="warning" />
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {isOwner
                ? 'Owner (Super Admin) mode: full control over Admin accounts, staff roles, line access, and factory license.'
                : 'Factory Admin mode: approve staff and assign Planner / IE / Supervisor / QC / Viewer roles only. Admin creation is restricted to the Owner.'}
            </p>
          </div>
        </div>

        {onRefreshUsers && (
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh Users
          </button>
        )}
      </div>

      {/* Pending Approval Alert Strip */}
      {pendingUsers.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>{pendingUsers.length} account(s)</strong> signed up and are waiting for Admin activation:{' '}
              <span className="font-mono">{pendingUsers.map((u) => u.email).join(', ')}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter('PENDING')}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
          >
            Show Pending Only
          </button>
        </div>
      )}

      {/* Search & Filter */}
      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search user name, email, or role..."
            className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-[#087F8C]"
          />
        </div>
        <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
          {(
            [
              ['ALL', `All (${visibleProfiles.length})`],
              ['PENDING', `Pending (${pendingUsers.length})`],
              ['ACTIVE', `Active (${visibleProfiles.length - pendingUsers.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              className={`min-h-[30px] rounded-lg px-2.5 ${
                statusFilter === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Users Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3.5 py-2.5">User</th>
              <th className="px-3.5 py-2.5">Status</th>
              <th className="px-3.5 py-2.5">Role (RLS Enforced)</th>
              <th className="px-3.5 py-2.5">Assigned Sewing Lines</th>
              <th className="px-3.5 py-2.5 text-right">Access Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((user) => {
              const isSelf = user.user_id === currentUserId;
              const isTargetProtected =
                isSelf || (!isOwner && (user.role === 'super_admin' || user.role === 'admin'));
              const isLineScoped = user.role === 'supervisor' || user.role === 'qc';
              const userLineSet = assignedMap.get(user.user_id) ?? new Set<string>();
              const isBusy = busyUserId === user.user_id;

              return (
                <tr key={user.user_id} className={!user.active ? 'bg-amber-50/40' : 'hover:bg-slate-50'}>
                  <td className="px-3.5 py-3">
                    <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-900">
                      <span>{user.full_name || 'Unnamed User'}</span>
                      {user.role === 'super_admin' && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                          <ShieldCheck className="h-3 w-3" /> Owner
                        </span>
                      )}
                      {isSelf && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">
                          <ShieldCheck className="h-3 w-3" /> You
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{user.email}</div>
                  </td>

                  <td className="px-3.5 py-3">
                    <StatusBadge
                      label={user.active ? 'Active' : 'Pending'}
                      tone={user.active ? 'success' : 'warning'}
                    />
                  </td>

                  <td className="px-3.5 py-3">
                    {isTargetProtected ? (
                      <span className="inline-flex rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-600">
                        {ROLE_LABEL_MAP[user.role] ?? user.role}
                      </span>
                    ) : (
                      <select
                        disabled={isBusy}
                        value={user.role}
                        onChange={(e) => runUpdate(user.user_id, { role: e.target.value as UserRole })}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                      >
                        {(isOwner ? ALL_ROLE_OPTIONS : STAFF_ROLE_OPTIONS).map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>

                  <td className="px-3.5 py-3">
                    {isLineScoped ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {lines.map((line) => {
                          const assigned = userLineSet.has(line.id);
                          return (
                            <button
                              key={line.id}
                              type="button"
                              disabled={isBusy}
                              onClick={() => runToggleLine(user.user_id, line.id, assigned)}
                              className={`min-h-[28px] rounded-lg border px-2.5 text-[11px] font-bold transition ${
                                assigned
                                  ? 'border-teal-600 bg-teal-600 text-white shadow-sm'
                                  : 'border-slate-200 bg-white text-slate-600 hover:border-teal-400 hover:text-teal-700'
                              }`}
                              title={assigned ? `Remove Line ${line.code}` : `Assign Line ${line.code}`}
                            >
                              {assigned ? '✓ ' : '+ '}Line {line.code}
                            </button>
                          );
                        })}
                        {userLineSet.size === 0 && (
                          <span className="text-[10px] font-semibold text-amber-700">
                            Assign at least 1 line
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                        <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
                        All Lines (Global Role)
                      </span>
                    )}
                  </td>

                  <td className="px-3.5 py-3 text-right">
                    {isTargetProtected ? (
                      <span className="text-[11px] font-medium text-slate-400">Protected</span>
                    ) : user.active ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runUpdate(user.user_id, { active: false })}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-[11px] font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        <UserX className="h-3.5 w-3.5" /> Suspend
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runUpdate(user.user_id, { active: true })}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-emerald-600 px-3 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <UserCheck className="h-3.5 w-3.5" /> Approve &amp; Activate
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                  No user accounts match the current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
