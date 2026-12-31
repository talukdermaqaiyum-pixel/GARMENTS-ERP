import React, { useMemo, useState } from 'react';
import { Download, Lock, Search } from 'lucide-react';
import { isAdminRole, type ErpDataset, type UserRole } from '../types/erp';
import { StatusBadge } from '../components/StatusBadge';
import { downloadCsv } from '../lib/exportCsv';

export const AuditLogPage: React.FC<{ data: ErpDataset; role: UserRole }> = ({ data, role }) => {
  const [query, setQuery] = useState('');
  const [tableFilter, setTableFilter] = useState('ALL');

  const tables = useMemo(
    () => Array.from(new Set(data.auditLogs.map((a) => a.table_name))),
    [data.auditLogs],
  );

  const filtered = useMemo(
    () =>
      data.auditLogs.filter((a) => {
        const matchTbl = tableFilter === 'ALL' || a.table_name === tableFilter;
        const q = query.trim().toLowerCase();
        const matchQ =
          !q ||
          a.table_name.toLowerCase().includes(q) ||
          a.action.toLowerCase().includes(q) ||
          a.changed_by.toLowerCase().includes(q) ||
          JSON.stringify(a.new_value ?? {}).toLowerCase().includes(q);
        return matchTbl && matchQ;
      }),
    [data.auditLogs, query, tableFilter],
  );

  if (!isAdminRole(role)) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-red-200 bg-red-50 p-8 text-center">
        <Lock className="mx-auto mb-3 h-8 w-8 text-red-600" />
        <h2 className="text-base font-bold text-red-900">Access Denied (RLS Policy)</h2>
        <p className="mt-1 text-xs text-red-800">
          The append-only audit log is restricted exclusively to the <strong>admin</strong> role.
        </p>
      </div>
    );
  }

  const handleExport = () => {
    downloadCsv('garments_mes_audit_log.csv', [
      ['Occurred At', 'Table', 'Action', 'Changed By', 'Old Value', 'New Value'],
      ...filtered.map((a) => [
        a.occurred_at,
        a.table_name,
        a.action,
        a.changed_by,
        a.old_value ? JSON.stringify(a.old_value) : '',
        a.new_value ? JSON.stringify(a.new_value) : '',
      ]),
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Security &amp; Governance</div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Append-Only Audit Log</h2>
          <p className="text-xs text-slate-500">
            UPDATE, DELETE &amp; TRUNCATE revoked in PostgreSQL. Admin read-only visibility via RLS.
          </p>
        </div>

        <button
          onClick={handleExport}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-4 w-4" /> Export CSV
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by user, action, table, or payload..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs"
          />
        </div>
        <select
          value={tableFilter}
          onChange={(e) => setTableFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="ALL">All Tables ({data.auditLogs.length})</option>
          {tables.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Table</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Changed By</th>
              <th className="px-4 py-3">Old Value</th>
              <th className="px-4 py-3">New Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((log) => (
              <tr key={log.id} className="align-top hover:bg-slate-50">
                <td className="tnum whitespace-nowrap px-4 py-3 font-mono text-[11px] text-slate-500">{log.occurred_at}</td>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-teal-700">{log.table_name}</td>
                <td className="px-4 py-3">
                  <StatusBadge
                    label={log.action}
                    tone={log.action === 'DELETE' ? 'danger' : log.action === 'APPROVE' ? 'success' : 'info'}
                  />
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-900">{log.changed_by}</td>
                <td className="max-w-[260px] break-all px-4 py-3 font-mono text-[10px] text-slate-500">
                  {log.old_value ? JSON.stringify(log.old_value) : '—'}
                </td>
                <td className="max-w-[260px] break-all px-4 py-3 font-mono text-[10px] text-slate-800">
                  {log.new_value ? JSON.stringify(log.new_value) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
