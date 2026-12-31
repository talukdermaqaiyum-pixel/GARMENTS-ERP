import React, { useEffect, useState } from 'react';
import { BookOpen, CalendarOff, Check, Lock, Pencil, PlayCircle, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { isAdminRole, isSuperAdminRole, type EfficiencyBasis, type ErpDataset, type SewingLine, type Shift, type UserRole } from '../types/erp';
import { DEFAULT_COT_CAP_MIN, computeShiftNetHours, directManpower } from '../lib/ieFormulas';
import { StatusBadge } from '../components/StatusBadge';
import { UserManagementPanel } from '../components/UserManagementPanel';

interface Props {
  data: ErpDataset;
  role: UserRole;
  currentUserId: string;
  efficiencyBasis?: EfficiencyBasis;
  cotCapMin?: number;
  factoryActive?: boolean;
  suspendedReason?: string;
  onUpdateFactorySettings?: (updates: { efficiencyBasis?: EfficiencyBasis; cotCapMin?: number }) => Promise<void> | void;
  onUpdateFactoryLicense?: (active: boolean, reason: string) => Promise<void> | void;
  onAddLine: (line: Omit<SewingLine, 'id'>) => void;
  onUpdateLine?: (
    lineId: string,
    updates: Partial<Pick<SewingLine, 'machines' | 'std_operators' | 'std_helpers' | 'active'>>,
  ) => void;
  onDeleteLine?: (lineId: string) => void;
  onAddShift: (shift: Omit<Shift, 'id'>) => void;
  onToggleShiftActive?: (shiftId: string, active: boolean) => void;
  onDeleteShift?: (shiftId: string) => void;
  onAddHoliday: (date: string, name: string) => void;
  onDeleteHoliday: (id: string) => void;
  onUpdateUserProfile: (userId: string, updates: { role?: UserRole; active?: boolean }) => Promise<void> | void;
  onToggleUserLine: (userId: string, lineId: string, assigned: boolean) => Promise<void> | void;
  onRefreshUsers?: () => Promise<void> | void;
}

export const MasterDataPage: React.FC<Props> = ({
  data,
  role,
  currentUserId,
  efficiencyBasis = 'HELPER_INCLUSIVE',
  cotCapMin = DEFAULT_COT_CAP_MIN,
  factoryActive = true,
  suspendedReason = '',
  onUpdateFactorySettings,
  onUpdateFactoryLicense,
  onAddLine,
  onUpdateLine,
  onDeleteLine,
  onAddShift,
  onToggleShiftActive,
  onDeleteShift,
  onAddHoliday,
  onDeleteHoliday,
  onUpdateUserProfile,
  onToggleUserLine,
  onRefreshUsers,
}) => {
  const isOwner = isSuperAdminRole(role);
  const isAdmin = isAdminRole(role);
  const [licenseReasonDraft, setLicenseReasonDraft] = useState(suspendedReason);
  const [licenseBusy, setLicenseBusy] = useState(false);
  useEffect(() => {
    setLicenseReasonDraft(suspendedReason);
  }, [suspendedReason]);
  const [lineCode, setLineCode] = useState('');
  const [floorId, setFloorId] = useState(data.floors[0]?.id ?? '');
  useEffect(() => {
    if (data.floors.length > 0 && !data.floors.some((f) => f.id === floorId)) {
      setFloorId(data.floors[0].id);
    }
  }, [data.floors, floorId]);
  const [machines, setMachines] = useState(40);
  const [stdOps, setStdOps] = useState(32);
  const [stdHlp, setStdHlp] = useState(6);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editMachines, setEditMachines] = useState(40);
  const [editOps, setEditOps] = useState(32);
  const [editHlp, setEditHlp] = useState(6);

  const [shiftName, setShiftName] = useState('');
  const [shiftStart, setShiftStart] = useState('08:00');
  const [shiftEnd, setShiftEnd] = useState('19:00');
  const [shiftBreak, setShiftBreak] = useState(60);

  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');

  const computedShift = computeShiftNetHours(shiftStart, shiftEnd, shiftBreak);

  const handleAddLine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !lineCode.trim()) return;
    onAddLine({
      code: lineCode.trim().toUpperCase(),
      floor_id: floorId,
      machines,
      std_operators: stdOps,
      std_helpers: stdHlp,
      active: true,
    });
    setLineCode('');
  };

  const handleAddShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !shiftName.trim() || computedShift.netHours <= 0) return;
    onAddShift({
      name: shiftName.trim(),
      start_time: shiftStart,
      end_time: shiftEnd,
      break_min: Math.max(0, shiftBreak),
      net_hours: computedShift.netHours,
      crosses_midnight: computedShift.crossesMidnight,
      active: true,
    });
    setShiftName('');
  };

  const handleAddHolidaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !holidayDate || !holidayName.trim()) return;
    onAddHoliday(holidayDate, holidayName.trim());
    setHolidayDate('');
    setHolidayName('');
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Configuration &amp; Standards</div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Master Data &amp; Planning Department SOPs</h2>
        <p className="text-xs text-slate-500">
          Manage sewing lines, shifts, holidays, and review the active Production &amp; Planning Department calculation standards.
        </p>
      </div>

      {/* Step 0: Factory Setup Readiness Strip */}
      <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4">
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">1. Active Lines</div>
          <div className="mt-1 flex items-center justify-between">
            <span className="tnum text-sm font-extrabold text-slate-900">{data.lines.filter((l) => l.active).length}</span>
            <StatusBadge label={data.lines.some((l) => l.active) ? 'Ready' : 'Needed'} tone={data.lines.some((l) => l.active) ? 'success' : 'warning'} />
          </div>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">2. Active Shifts</div>
          <div className="mt-1 flex items-center justify-between">
            <span className="tnum text-sm font-extrabold text-slate-900">{data.shifts.filter((s) => s.active).length}</span>
            <StatusBadge label={data.shifts.some((s) => s.active) ? 'Ready' : 'Needed'} tone={data.shifts.some((s) => s.active) ? 'success' : 'warning'} />
          </div>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">3. Holidays</div>
          <div className="mt-1 flex items-center justify-between">
            <span className="tnum text-sm font-extrabold text-slate-900">{data.holidays.length}</span>
            <StatusBadge label={data.holidays.length > 0 ? 'Set' : 'Optional'} tone={data.holidays.length > 0 ? 'success' : 'neutral'} />
          </div>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">4. IE Rule &amp; COT Cap</div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="truncate text-xs font-extrabold text-slate-900">
              {efficiencyBasis === 'OPERATOR_ONLY' ? 'Op-Only' : 'Op+Hlp'} · {cotCapMin}m
            </span>
            <StatusBadge label="Active" tone="info" />
          </div>
        </div>
      </div>

      {/* Owner-Only Factory License & Subscription Kill-Switch */}
      {isOwner && onUpdateFactoryLicense && (
        <div
          className={`rounded-2xl border p-5 shadow-sm ${
            factoryActive
              ? 'border-indigo-200 bg-gradient-to-r from-indigo-50/80 via-white to-white'
              : 'border-red-300 bg-red-50'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                  factoryActive ? 'bg-indigo-600 text-white' : 'bg-red-600 text-white'
                }`}
              >
                {factoryActive ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Owner License &amp; Factory Access Control
                  </h3>
                  <StatusBadge
                    label={factoryActive ? 'FACTORY ACTIVE' : 'FACTORY PAUSED'}
                    tone={factoryActive ? 'success' : 'danger'}
                  />
                  <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                    Owner Only
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  {factoryActive
                    ? 'Pause factory access with 1 click if subscription/payment stops. Blocks all non-owner accounts on Web & Android immediately via PostgreSQL RLS.'
                    : 'All Factory Admin, Planner, IE, Supervisor, QC, and Viewer accounts are currently BLOCKED on Web & Android. Only you (Owner) can access.'}
                </p>
              </div>
            </div>

            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              <input
                value={licenseReasonDraft}
                onChange={(e) => setLicenseReasonDraft(e.target.value)}
                placeholder="Reason shown when paused (e.g., Payment overdue)"
                className="min-w-[240px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-600"
              />
              {factoryActive ? (
                <button
                  type="button"
                  disabled={licenseBusy}
                  onClick={async () => {
                    if (
                      !window.confirm(
                        'Pause access for ALL factory users on Web & Android? Only Owner (Super Admin) will be able to log in.',
                      )
                    ) {
                      return;
                    }
                    setLicenseBusy(true);
                    try {
                      await onUpdateFactoryLicense(
                        false,
                        licenseReasonDraft.trim() ||
                          'Factory subscription is paused. Please contact the system owner.',
                      );
                    } finally {
                      setLicenseBusy(false);
                    }
                  }}
                  className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Pause Factory Access
                </button>
              ) : (
                <button
                  type="button"
                  disabled={licenseBusy}
                  onClick={async () => {
                    setLicenseBusy(true);
                    try {
                      await onUpdateFactoryLicense(true, '');
                    } finally {
                      setLicenseBusy(false);
                    }
                  }}
                  className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                >
                  <PlayCircle className="h-3.5 w-3.5" />
                  Resume Factory Access
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Admin User Approval, Role & Line Access Manager */}
      {isAdmin && (
        <UserManagementPanel
          currentUserId={currentUserId}
          currentUserRole={role}
          profiles={data.profiles}
          lines={data.lines}
          userLines={data.userLines}
          onUpdateUserProfile={onUpdateUserProfile}
          onToggleUserLine={onToggleUserLine}
          onRefreshUsers={onRefreshUsers}
        />
      )}

      {/* Sewing Lines & Shifts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Sewing Line Configuration</h3>
              <p className="text-xs text-slate-500">Dynamic line master · helper-inclusive manpower</p>
            </div>
            <StatusBadge label={`${data.lines.length} Lines`} tone="info" />
          </div>

          {isAdmin && (
            <form onSubmit={handleAddLine} className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <input value={lineCode} onChange={(e) => setLineCode(e.target.value)} placeholder="Code (E)" required className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5" />
              <select value={floorId} onChange={(e) => setFloorId(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1.5">
                {data.floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              <input type="number" min={1} value={machines} onChange={(e) => setMachines(Number(e.target.value))} className="w-16 rounded-lg border border-slate-200 px-2 py-1.5" title="Machines" />
              <input type="number" min={1} value={stdOps} onChange={(e) => setStdOps(Number(e.target.value))} className="w-14 rounded-lg border border-slate-200 px-2 py-1.5" title="Operators" />
              <input type="number" min={0} value={stdHlp} onChange={(e) => setStdHlp(Number(e.target.value))} className="w-14 rounded-lg border border-slate-200 px-2 py-1.5" title="Helpers" />
              <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#087F8C] px-3 py-1.5 font-bold text-white">
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </form>
          )}

          <table className="w-full text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Line</th>
                <th className="px-3 py-2">Floor</th>
                <th className="px-3 py-2">M/Cs</th>
                <th className="px-3 py-2">Op + Hlp = M</th>
                <th className="px-3 py-2">Status</th>
                {isAdmin && <th className="px-3 py-2 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.lines.map((l) => {
                const isEditing = editingLineId === l.id;
                return (
                  <tr key={l.id}>
                    <td className="px-3 py-2.5 font-bold">Line {l.code}</td>
                    <td className="px-3 py-2.5 text-slate-600">{data.floors.find((f) => f.id === l.floor_id)?.name}</td>
                    <td className="tnum px-3 py-2.5">
                      {isEditing ? (
                        <input
                          type="number"
                          min={1}
                          value={editMachines}
                          onChange={(e) => setEditMachines(Math.max(1, Number(e.target.value) || 1))}
                          className="w-14 rounded border border-teal-300 px-1.5 py-0.5 text-xs"
                        />
                      ) : (
                        l.machines
                      )}
                    </td>
                    <td className="tnum px-3 py-2.5">
                      {isEditing ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            value={editOps}
                            onChange={(e) => setEditOps(Math.max(1, Number(e.target.value) || 1))}
                            className="w-12 rounded border border-teal-300 px-1.5 py-0.5 text-xs"
                            title="Operators"
                          />
                          <span>+</span>
                          <input
                            type="number"
                            min={0}
                            value={editHlp}
                            onChange={(e) => setEditHlp(Math.max(0, Number(e.target.value) || 0))}
                            className="w-12 rounded border border-teal-300 px-1.5 py-0.5 text-xs"
                            title="Helpers"
                          />
                        </div>
                      ) : (
                        <>
                          {l.std_operators}+{l.std_helpers} = <strong>{directManpower(l.std_operators, l.std_helpers)}</strong>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {isAdmin && onUpdateLine ? (
                        <button
                          type="button"
                          onClick={() => onUpdateLine(l.id, { active: !l.active })}
                          title={l.active ? 'Click to deactivate line' : 'Click to activate line'}
                          className="cursor-pointer transition hover:opacity-80"
                        >
                          <StatusBadge label={l.active ? 'Active' : 'Inactive'} tone={l.active ? 'success' : 'neutral'} />
                        </button>
                      ) : (
                        <StatusBadge label={l.active ? 'Active' : 'Inactive'} tone={l.active ? 'success' : 'neutral'} />
                      )}
                    </td>
                    {isAdmin && (
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateLine?.(l.id, {
                                    machines: editMachines,
                                    std_operators: editOps,
                                    std_helpers: editHlp,
                                  });
                                  setEditingLineId(null);
                                }}
                                className="rounded border border-emerald-200 p-1 text-emerald-700 hover:bg-emerald-50"
                                title="Save line manpower"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingLineId(null)}
                                className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-50"
                                title="Cancel"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : (
                            <>
                              {onUpdateLine && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingLineId(l.id);
                                    setEditMachines(l.machines);
                                    setEditOps(l.std_operators);
                                    setEditHlp(l.std_helpers);
                                  }}
                                  className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-50"
                                  title={`Edit Line ${l.code}`}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {onDeleteLine && data.lines.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (window.confirm(`Delete Line ${l.code}?`)) {
                                      onDeleteLine(l.id);
                                    }
                                  }}
                                  className="rounded border border-red-200 p-1 text-red-600 hover:bg-red-50"
                                  title={`Delete Line ${l.code}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Shift &amp; Working Hours</h3>
              <p className="text-xs text-slate-500">Default 8h base + 2h OT (10h compliance cap)</p>
            </div>
            <StatusBadge label={`${data.shifts.length} Shifts`} tone="info" />
          </div>

          {isAdmin && (
            <form onSubmit={handleAddShift} className="mb-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <input value={shiftName} onChange={(e) => setShiftName(e.target.value)} placeholder="Shift Name (e.g. Night)" required className="min-w-[140px] flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                <input type="time" value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1.5" title="Start time" />
                <input type="time" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1.5" title="End time" />
                <input type="number" min={0} max={240} value={shiftBreak} onChange={(e) => setShiftBreak(Number(e.target.value))} className="w-16 rounded-lg border border-slate-200 px-2 py-1.5" title="Break minutes" />
                <button type="submit" disabled={computedShift.netHours <= 0} className="inline-flex items-center gap-1 rounded-lg bg-[#087F8C] px-3 py-1.5 font-bold text-white disabled:opacity-50">
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
              <div className="text-[11px] text-slate-500">
                Computed Net Hours: <strong className="tnum text-slate-800">{computedShift.netHours}h</strong>
                {computedShift.crossesMidnight && <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">Overnight (+1d)</span>}
              </div>
            </form>
          )}

          <table className="w-full text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Shift</th>
                <th className="px-3 py-2">Window</th>
                <th className="px-3 py-2">Break</th>
                <th className="px-3 py-2">Net Hrs</th>
                <th className="px-3 py-2">Status</th>
                {isAdmin && <th className="px-3 py-2 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.shifts.map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2.5 font-semibold text-slate-900">{s.name}</td>
                  <td className="tnum px-3 py-2.5 text-slate-600">
                    {s.start_time}–{s.end_time}
                    {s.crosses_midnight && <span className="ml-1 text-[10px] font-bold text-indigo-600">(+1d)</span>}
                  </td>
                  <td className="tnum px-3 py-2.5">{s.break_min}m</td>
                  <td className="tnum px-3 py-2.5 font-bold">
                    {s.net_hours}h {s.net_hours > 10 && <span className="text-[10px] text-amber-600">(OT Warn)</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    {isAdmin && onToggleShiftActive ? (
                      <button
                        type="button"
                        onClick={() => onToggleShiftActive(s.id, !s.active)}
                        title={s.active ? 'Click to deactivate shift' : 'Click to activate shift'}
                        className="cursor-pointer transition hover:opacity-80"
                      >
                        <StatusBadge label={s.active ? 'Active' : 'Inactive'} tone={s.active ? 'success' : 'neutral'} />
                      </button>
                    ) : (
                      <StatusBadge label={s.active ? 'Active' : 'Inactive'} tone={s.active ? 'success' : 'neutral'} />
                    )}
                  </td>
                  {isAdmin && (
                    <td className="px-3 py-2.5 text-right">
                      {onDeleteShift && data.shifts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Delete shift "${s.name}"?`)) {
                              onDeleteShift(s.id);
                            }
                          }}
                          className="rounded border border-red-200 p-1 text-red-600 hover:bg-red-50"
                          title={`Delete ${s.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Factory Holidays */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarOff className="h-4 w-4 text-rose-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Factory Holidays</h3>
              <p className="text-xs text-slate-500">
                Fridays are automatically excluded every week. Add public/festival holidays here to skip them in Ramp-Up &amp; Gantt schedules.
              </p>
            </div>
          </div>
          <StatusBadge label={`${data.holidays.length} Holidays`} tone="warning" />
        </div>

        {isAdmin && (
          <form onSubmit={handleAddHolidaySubmit} className="mb-3 flex flex-wrap items-center gap-2 text-xs">
            <input type="date" value={holidayDate} onChange={(e) => setHolidayDate(e.target.value)} required className="rounded-lg border border-slate-200 px-2.5 py-1.5" />
            <input value={holidayName} onChange={(e) => setHolidayName(e.target.value)} placeholder="Holiday name (e.g. Victory Day)" required className="min-w-[200px] flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5" />
            <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#087F8C] px-3 py-1.5 font-bold text-white">
              <Plus className="h-3.5 w-3.5" /> Add Holiday
            </button>
          </form>
        )}

        <table className="w-full text-left text-xs">
          <thead className="border-y border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Holiday Name</th>
              {isAdmin && <th className="px-3 py-2 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[...data.holidays]
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((h) => (
                <tr key={h.id}>
                  <td className="tnum px-3 py-2.5 font-mono font-semibold text-slate-800">{h.date}</td>
                  <td className="px-3 py-2.5 text-slate-700">{h.name}</td>
                  {isAdmin && (
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteHoliday(h.id)}
                        className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                        aria-label="Delete holiday"
                        title="Delete holiday"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            {data.holidays.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 3 : 2} className="px-3 py-6 text-center text-slate-400">
                  No additional holidays configured (Fridays still excluded automatically).
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Factory-wide Efficiency Basis & COT Cap Setting */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Factory IE Calculation Basis (Admin Only)</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Match this single factory rule to how your IE builds SMV—prevents mixing Operator-Only SMV with Helper-Inclusive headcount.
            </p>
          </div>
          <StatusBadge
            label={efficiencyBasis === 'OPERATOR_ONLY' ? 'Operator-Only' : 'Helper-Inclusive'}
            tone="info"
          />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Line Target &amp; Efficiency Formula</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!isAdmin || !onUpdateFactorySettings}
                onClick={() => onUpdateFactorySettings?.({ efficiencyBasis: 'HELPER_INCLUSIVE' })}
                className={`min-h-[38px] rounded-xl border px-3.5 text-xs font-bold transition disabled:cursor-not-allowed ${
                  efficiencyBasis === 'HELPER_INCLUSIVE'
                    ? 'border-[#087F8C] bg-teal-50 text-teal-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Helper-Inclusive ((Op+Hlp) × 60 ÷ SMV)
              </button>
              <button
                type="button"
                disabled={!isAdmin || !onUpdateFactorySettings}
                onClick={() => onUpdateFactorySettings?.({ efficiencyBasis: 'OPERATOR_ONLY' })}
                className={`min-h-[38px] rounded-xl border px-3.5 text-xs font-bold transition disabled:cursor-not-allowed ${
                  efficiencyBasis === 'OPERATOR_ONLY'
                    ? 'border-[#087F8C] bg-teal-50 text-teal-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Operator-Only ((Op × 60) ÷ SMV)
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Applies live across IE Standards, Capacity, Gantt, Dashboard, Floor Ops, Andon &amp; Reports. OB tracks <strong>H/P</strong> &amp; <strong>Ironman</strong> separately; on Sewing Lines &amp; Floor logs, include support staff in <strong>Helpers</strong>.
            </p>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Default Feeding Time / COT Cap (min)</div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min={0}
                max={480}
                disabled={!isAdmin || !onUpdateFactorySettings}
                value={cotCapMin}
                onChange={(e) => {
                  const val = Math.max(0, Math.min(480, Math.round(Number(e.target.value) || 0)));
                  onUpdateFactorySettings?.({ cotCapMin: val });
                }}
                className="tnum w-28 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-bold text-slate-900 disabled:bg-slate-50"
              />
              <span className="text-xs text-slate-500">
                Caps auto <code className="font-mono">SMV × 20</code> (e.g., 17m shirt → {cotCapMin} min instead of 340 min)
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Active Production & Planning Department Standards Reference */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-teal-600" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">Production &amp; Planning Department Standards (Active Rules)</h3>
            <p className="text-xs text-slate-500">
              Automatically enforced across Capacity Booking, Line Loading Gantt, and IE Standards.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Peak Plan Efficiency */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
            <h4 className="mb-2 font-bold text-slate-900">1. Peak Production Plan Efficiency</h4>
            <table className="w-full text-left text-[11px]">
              <thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-1">SMV Range</th><th className="py-1 text-right">Plan Eff %</th></tr></thead>
              <tbody className="divide-y divide-slate-200/70">
                <tr><td className="py-1.5">4.50 – 14.00 min</td><td className="tnum py-1.5 text-right font-bold text-teal-700">65%</td></tr>
                <tr><td className="py-1.5">14.01 – 20.00 min</td><td className="tnum py-1.5 text-right font-bold text-teal-700">55%</td></tr>
                <tr><td className="py-1.5">Above 20.00 min</td><td className="tnum py-1.5 text-right font-bold text-teal-700">50%</td></tr>
              </tbody>
            </table>
          </div>

          {/* New Style Ladder */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
            <h4 className="mb-2 font-bold text-slate-900">2. New Style Planning Ladder</h4>
            <table className="w-full text-left text-[11px]">
              <thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-1">SMV</th><th className="py-1 text-right">D1 / D2 / D3 / D4</th></tr></thead>
              <tbody className="divide-y divide-slate-200/70">
                <tr><td className="py-1.5">4.5 – 6.5</td><td className="tnum py-1.5 text-right font-semibold">60 / 80 / 100%</td></tr>
                <tr><td className="py-1.5">7.0 – 10.0</td><td className="tnum py-1.5 text-right font-semibold">50 / 80 / 100%</td></tr>
                <tr><td className="py-1.5">11.0 – 20.0</td><td className="tnum py-1.5 text-right font-semibold">50 / 70 / 80 / 100%</td></tr>
                <tr><td className="py-1.5">Above 20.0</td><td className="tnum py-1.5 text-right font-semibold">40 / 60 / 80 / 100%</td></tr>
              </tbody>
            </table>
          </div>

          {/* Repeat Style Ladder & Feeding Time */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
            <h4 className="mb-2 font-bold text-slate-900">3. Repeat Style (≤6 Wks) &amp; Feeding</h4>
            <table className="w-full text-left text-[11px]">
              <thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-1">SMV</th><th className="py-1 text-right">D1 / D2 / D3</th></tr></thead>
              <tbody className="divide-y divide-slate-200/70">
                <tr><td className="py-1.5">4.5 – 6.5</td><td className="tnum py-1.5 text-right font-semibold">80 / 100%</td></tr>
                <tr><td className="py-1.5">7.0 – 10.0</td><td className="tnum py-1.5 text-right font-semibold">70 / 100%</td></tr>
                <tr><td className="py-1.5">11.0 – 20.0</td><td className="tnum py-1.5 text-right font-semibold">70 / 80 / 100%</td></tr>
                <tr><td className="py-1.5">Above 20.0</td><td className="tnum py-1.5 text-right font-semibold">60 / 80 / 100%</td></tr>
              </tbody>
            </table>
            <div className="mt-2.5 border-t border-slate-200 pt-2 text-[11px] text-slate-700">
              <div><strong>Feeding Time:</strong> min(SMV × 20, {cotCapMin} min cap) (+20% if Easy→Critical)</div>
              <div className="mt-0.5"><strong>First Day Rule:</strong> Prev balance &gt; 75% day output → Next day</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
